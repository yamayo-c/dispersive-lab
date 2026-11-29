import { describe, expect, it } from "vitest";
import { relativeDrift, sineGordonEnergy } from "../../../lib/conserved";
import { createSolver, defaultParams, sampleExact, totalSteps, type SineGordonSetup } from "../../../lib/simulation";
import { FFT, wavenumbers } from "../../../solvers/fft";
import { gridPoints, makeGrid } from "../../../solvers/grid";
import presets from "./presets";
import sim, { BREATHER, KINK_ANTIKINK, KINK_KINK, closestApproach, collisionShift, gammaOf, halfSpan } from "./sim";

interface RunOptions {
  n?: number;
  dtFactor?: number;
  /** 途中で止めるステップ数（省略時は最後まで） */
  steps?: number;
}

function setupFor(params: Record<string, number>, opts: RunOptions = {}): SineGordonSetup {
  const base = sim.setup({ ...defaultParams(sim), ...params });
  return { ...base, grid: makeGrid(opts.n ?? base.grid.n, base.grid.length), dt: base.dt * (opts.dtFactor ?? 1) };
}

const cache = new Map<string, ReturnType<typeof runUncached>>();

/** ページと同じ設定（格子点の数・時間刻みは変えられる）で計算する（同じ設定の結果は使い回す） */
function run(params: Record<string, number>, opts: RunOptions = {}) {
  const key = JSON.stringify([params, opts]);
  let r = cache.get(key);
  if (!r) {
    r = runUncached(params, opts);
    cache.set(key, r);
  }
  return r;
}

function runUncached(params: Record<string, number>, opts: RunOptions) {
  const setup = setupFor(params, opts);
  const solver = createSolver(setup);
  const u0 = solver.values();
  const ut0 = solver.velocity();
  const t0 = solver.t;
  const steps = opts.steps ?? totalSteps(setup);
  // ブリーザーの中心の高さ（各ステップの u(0, t) の最大）も記録する
  const center = setup.grid.n / 2;
  let peak = Math.abs(u0[center]!);
  for (let s = 0; s < steps; s++) {
    solver.step(1);
    peak = Math.max(peak, Math.abs(solver.values()[center]!));
  }
  return { setup, t0, u0, ut0, t: solver.t, u: solver.values(), ut: solver.velocity(), peak };
}

type Run = ReturnType<typeof run>;

function maxError(r: Run): number {
  const e = sampleExact(r.setup, r.t)!.re;
  let m = 0;
  for (let j = 0; j < e.length; j++) m = Math.max(m, Math.abs(r.u[j]! - e[j]!));
  return m;
}

function energies(r: Run) {
  const w = r.setup.winding ?? 0;
  return { e0: sineGordonEnergy(r.setup.grid, r.u0, r.ut0, w), e1: sineGordonEnergy(r.setup.grid, r.u, r.ut, w) };
}

/**
 * 格子上の u を Fourier 補間した関数が値 level をとる位置（区間 (lo, hi) にただ 1 つあるもの）。
 * 巻き数のある解は ramp を引いた周期関数を補間してから ramp を足し戻す。格子点で符号の変わる区間を探して二分法で詰める。
 */
function crossing(setup: SineGordonSetup, u: Float64Array, level: number, lo: number, hi: number): number {
  const { grid } = setup;
  const n = grid.n;
  const slope = (2 * Math.PI * (setup.winding ?? 0)) / grid.length;
  const x = gridPoints(grid);
  const re = u.map((v, j) => v - slope * (x[j]! - grid.xMin));
  const im = new Float64Array(n);
  new FFT(n).forward(re, im);
  const k = wavenumbers(n, grid.length);
  k[n / 2] = 0;
  const f = (y: number) => {
    let s = 0;
    for (let j = 0; j < n; j++) {
      const p = k[j]! * (y - grid.xMin);
      s += re[j]! * Math.cos(p) - im[j]! * Math.sin(p);
    }
    return s / n + slope * (y - grid.xMin) - level;
  };
  let a = Number.NaN;
  let b = Number.NaN;
  let found = 0;
  for (let j = 0; j + 1 < n; j++) {
    if (x[j]! < lo || x[j + 1]! > hi) continue;
    if (Math.sign(u[j]! - level) !== Math.sign(u[j + 1]! - level)) {
      a = x[j]!;
      b = x[j + 1]!;
      found++;
    }
  }
  expect(found).toBe(1);
  let fa = f(a);
  for (let i = 0; i < 50; i++) {
    const m = (a + b) / 2;
    const fm = f(m);
    if (Math.sign(fm) === Math.sign(fa)) {
      a = m;
      fa = fm;
    } else b = m;
  }
  return (a + b) / 2;
}

/**
 * キンク–反キンクの衝突による前へのずれ（数値解から測ったもの）。
 * 衝突前 t = −T に左にいる反キンクの中心（u = −π、x < 0）と、衝突後 t = T に右にいるもの（u = π、x > 0）の差から、
 * 衝突しなかった場合に進む距離 2vT を引く。
 */
function measuredShift(r: Run, v: number): number {
  const T = halfSpan(v);
  const before = crossing(r.setup, r.u0, -Math.PI, -r.setup.grid.length / 2, 0);
  const after = crossing(r.setup, r.u, Math.PI, 0, r.setup.grid.length / 2);
  return after - before - 2 * v * T;
}

const KA = (v: number) => ({ type: KINK_ANTIKINK, v });
const KK = (v: number) => ({ type: KINK_KINK, v });
const BR = (omega: number) => ({ type: BREATHER, omega });

describe("sine-Gordon のキンク衝突とブリーザー", () => {
  it("[厳密解] 既定（キンク–反キンク v = 0.5）で、t = T の数値解と Perring–Skyrme 解の最大誤差が 1e-4 未満", () => {
    const r = run(KA(0.5));
    const err = maxError(r);
    console.info(`既定: t ∈ [${r.t0}, ${r.t}] の最大誤差 ${err.toExponential(3)}`);
    expect(r.t0).toBe(-20);
    expect(r.t).toBeCloseTo(20, 9);
    expect(err).toBeLessThan(1e-4);
  });

  it("[厳密解] 範囲の端（v = 0.1, 0.9、ω = 0.1, 0.9）とキンク–キンク・ブリーザーでも厳密解と一致する", () => {
    const cases: [string, Record<string, number>, number][] = [
      ["キンク–反キンク v = 0.1", KA(0.1), 1e-3],
      ["キンク–反キンク v = 0.9", KA(0.9), 1e-4],
      ["キンク–キンク v = 0.1", KK(0.1), 1e-3],
      ["キンク–キンク v = 0.5", KK(0.5), 1e-4],
      ["キンク–キンク v = 0.9", KK(0.9), 1e-4],
      ["ブリーザー ω = 0.1", BR(0.1), 2e-2],
      ["ブリーザー ω = 0.6", BR(0.6), 1e-4],
      ["ブリーザー ω = 0.9", BR(0.9), 1e-4],
    ];
    for (const [name, p, tol] of cases) {
      const r = run(p);
      const err = maxError(r);
      console.info(`${name}: t = ${r.t.toFixed(3)} の最大誤差 ${err.toExponential(3)}（閾値 ${tol}）`);
      expect(err).toBeLessThan(tol);
    }
  });

  it("[厳密解] キンク–反キンクがすれ違ったあとのずれが、理論値 2√(1 − v²) ln(1/v) と 1e-3 以内で一致する", () => {
    for (const v of [0.1, 0.2, 0.5, 0.9]) {
      const d = measuredShift(run(KA(v)), v);
      const theory = collisionShift(v);
      console.info(`v = ${v}: 測ったずれ ${d.toFixed(6)}、理論値 ${theory.toFixed(6)}、差 ${Math.abs(d - theory).toExponential(2)}`);
      expect(Math.abs(d - theory)).toBeLessThan(1e-3);
    }
  });

  it("[収束] 時間刻みを半分にすると最大誤差がおよそ 1/16 になる（4 次精度）", () => {
    for (const [name, p] of [
      ["既定", KA(0.5)],
      ["キンク–反キンク v = 0.1", KA(0.1)],
      ["ブリーザー ω = 0.6", BR(0.6)],
    ] as const) {
      const e1 = maxError(run(p));
      const e2 = maxError(run(p, { dtFactor: 0.5 }));
      console.info(`${name}: 最大誤差 ${e1.toExponential(3)} → ${e2.toExponential(3)}、比 ${(e1 / e2).toFixed(2)}`);
      expect(e1 / e2).toBeGreaterThan(12);
      expect(e1 / e2).toBeLessThan(20);
    }
  });

  it("[収束] 格子点を半分（N = 512）、時間刻みを半分にしても、すれ違いのずれは理論値と 1e-3 以内で変わらない", () => {
    for (const v of [0.1, 0.5, 0.9]) {
      for (const opts of [{ n: 512 }, { dtFactor: 0.5 }]) {
        const d = measuredShift(run(KA(v), opts), v);
        const theory = collisionShift(v);
        console.info(`v = ${v} ${JSON.stringify(opts)}: ずれ ${d.toFixed(6)}（理論 ${theory.toFixed(6)}）`);
        expect(Math.abs(d - theory)).toBeLessThan(1e-3);
      }
    }
  });

  it("[保存量] エネルギーが理論値（16γ、16√(1 − ω²)）と 1e-8 以内で一致し、計算の間の相対変化が 1e-10 未満", () => {
    const cases: [string, Record<string, number>, number][] = [
      ["既定", KA(0.5), 16 * gammaOf(0.5)],
      ["キンク–反キンク v = 0.1", KA(0.1), 16 * gammaOf(0.1)],
      ["キンク–反キンク v = 0.9", KA(0.9), 16 * gammaOf(0.9)],
      ["キンク–キンク v = 0.5", KK(0.5), 16 * gammaOf(0.5)],
      ["キンク–キンク v = 0.9", KK(0.9), 16 * gammaOf(0.9)],
      ["ブリーザー ω = 0.1", BR(0.1), 16 * Math.sqrt(1 - 0.01)],
      ["ブリーザー ω = 0.6", BR(0.6), 16 * Math.sqrt(1 - 0.36)],
      ["ブリーザー ω = 0.9", BR(0.9), 16 * Math.sqrt(1 - 0.81)],
    ];
    for (const [name, p, theory] of cases) {
      const { e0, e1 } = energies(run(p));
      const dTheory = relativeDrift(e0, theory);
      const drift = relativeDrift(e1, e0);
      console.info(`${name}: E = ${e0.toFixed(10)}（理論 ${theory.toFixed(10)}、差 ${dTheory.toExponential(2)}）、相対変化 ${drift.toExponential(2)}`);
      expect(dTheory).toBeLessThan(1e-8);
      expect(drift).toBeLessThan(1e-10);
    }
  });

  describe("やってみる", () => {
    const byLabel = (label: string) => {
      const p = presets.find((q) => q.label === label);
      if (!p) throw new Error(label);
      return p.params;
    };

    it("[やってみる] ゆっくりすれ違う: ずれが 3.15 で、v = 0.5 の 1.20 の 2.6 倍", () => {
      const p = byLabel("ゆっくりすれ違う");
      const slow = measuredShift(run(p), p.v!);
      const fast = measuredShift(run(KA(0.5)), 0.5);
      console.info(`v = 0.2: ${slow.toFixed(4)}、v = 0.5: ${fast.toFixed(4)}、比 ${(slow / fast).toFixed(3)}`);
      expect(slow.toFixed(2)).toBe("3.15");
      expect(fast.toFixed(2)).toBe("1.20");
      expect((slow / fast).toFixed(1)).toBe("2.6");
    });

    it("[やってみる] キンクどうし: t = 0 に x = ±1.25 まで近づき、その後は離れていく", () => {
      const p = byLabel("キンクどうし");
      const v = p.v!;
      const T = halfSpan(v);
      const setup = setupFor(p);
      const half = Math.round(T / setup.dt);
      const mid = run(p, { steps: half });
      expect(mid.t).toBeCloseTo(0, 9);
      // 左のキンクは u = π、右のキンクは u = 3π を通る
      const left = crossing(mid.setup, mid.u, Math.PI, -setup.grid.length / 2, 0);
      const right = crossing(mid.setup, mid.u, 3 * Math.PI, 0, setup.grid.length / 2);
      const end = run(p);
      const rightEnd = crossing(end.setup, end.u, 3 * Math.PI, 0, setup.grid.length / 2);
      console.info(`t = 0 のキンクの中心 ${left.toFixed(6)}, ${right.toFixed(6)}（理論 ±${closestApproach(v).toFixed(6)}）、t = T では ${rightEnd.toFixed(3)}`);
      expect(closestApproach(v).toFixed(2)).toBe("1.25");
      expect(Math.abs(right - closestApproach(v))).toBeLessThan(1e-3);
      expect(Math.abs(left + closestApproach(v))).toBeLessThan(1e-3);
      expect(rightEnd).toBeGreaterThan(right + v * T * 0.9);
    });

    it("[やってみる] 高いブリーザー: 中心の高さが 5.48、周期 31.4 で 4 周期のあとも厳密解どおり", () => {
      const p = byLabel("高いブリーザー");
      const omega = p.omega!;
      const r = run(p);
      const height = 4 * Math.atan(Math.sqrt(1 - omega * omega) / omega);
      const err = maxError(r);
      console.info(`ω = ${omega}: 中心の高さ ${r.peak.toFixed(5)}（理論 ${height.toFixed(5)}）、周期 ${((2 * Math.PI) / omega).toFixed(3)}、t = ${r.t.toFixed(3)} の最大誤差 ${err.toExponential(2)}`);
      expect(height.toFixed(2)).toBe("5.48");
      expect(r.peak.toFixed(2)).toBe("5.48");
      expect(((2 * Math.PI) / omega).toFixed(1)).toBe("31.4");
      expect(r.t).toBeCloseTo((8 * Math.PI) / omega, 9);
      expect(err).toBeLessThan(1e-2);
    });
  });
});
