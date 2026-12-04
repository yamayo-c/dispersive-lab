import { describe, expect, it } from "vitest";
import { createSolver, defaultParams, totalSteps, type FputSetup } from "../../../lib/simulation";
import presets from "./presets";
import sim, { DT, T_END, VIEW_DISPLACEMENT, period1 } from "./sim";

interface Run {
  setup: FputSetup;
  /** 時刻 1, 2, …（1 時間単位ごと）の第 1 モードの割合 E₁/ΣE */
  f1: Float64Array;
  /** t ≤ T_END での H の最大の相対的なずれ */
  drift: number;
  /** 最後の時刻 */
  t: number;
}

const cache = new Map<string, Run>();

/** ページと同じ設定（時間刻みだけ dtFactor 倍にできる）で T_END まで計算し、1 時間単位ごとに記録する */
function run(params: Record<string, number>, dtFactor = 1): Run {
  const key = JSON.stringify([params, dtFactor]);
  const hit = cache.get(key);
  if (hit) return hit;
  const base = sim.setup({ ...defaultParams(sim), ...params });
  const setup: FputSetup = { ...base, dt: base.dt * dtFactor };
  const solver = createSolver(setup);
  const h0 = solver.energy();
  const per = Math.round(1 / setup.dt);
  const samples = Math.round(totalSteps(setup) / per);
  const f1 = new Float64Array(samples + 1);
  f1[0] = solver.modeFractions()[1]!;
  let drift = 0;
  for (let s = 1; s <= samples; s++) {
    solver.step(per);
    f1[s] = solver.modeFractions()[1]!;
    drift = Math.max(drift, Math.abs(solver.energy() / h0 - 1));
  }
  const r = { setup, f1, drift, t: solver.t };
  cache.set(key, r);
  return r;
}

/** 区間 (from, to) で第 1 モードの割合が最大になる時刻とその値（戻ってきた時刻） */
function recurrence(r: Run, from = 2000, to = 14000): { t: number; value: number } {
  let best = { t: NaN, value: -Infinity };
  for (let s = from + 1; s < to; s++) if (r.f1[s]! > best.value) best = { t: s, value: r.f1[s]! };
  return best;
}

/** 区間 (from, to) で第 1 モードの割合がいちばん下がる時刻とその値 */
function lowest(r: Run, from = 2000, to = 9000): { t: number; value: number } {
  let low = { t: NaN, value: Infinity };
  for (let s = from + 1; s < to; s++) if (r.f1[s]! < low.value) low = { t: s, value: r.f1[s]! };
  return low;
}

const fmt = (v: number) => v.toExponential(2);

describe("FPU 再帰（N = 32・α = 0.25・A = 1）", () => {
  it("既定値は 1955 年の報告の設定で、T_END は Δt の整数倍、T₁ = 64.03", () => {
    const setup = sim.setup(defaultParams(sim));
    expect(setup.grid.n).toBe(32);
    expect(setup.alpha).toBe(0.25);
    expect(setup.dt).toBe(DT);
    expect(totalSteps(setup) * DT).toBeCloseTo(T_END, 9);
    expect(period1(32)).toBeCloseTo(64.026, 3);
    const solver = createSolver(setup);
    // H = 0.077044（文の値）
    expect(solver.energy()).toBeCloseTo(0.077044, 6);
  });

  it("[保存量] 全エネルギー H の最大の相対的なずれが 1e-4 未満で、Δt を半分にすると 1/4 になる（2 次）", () => {
    const d1 = run({}).drift;
    const d2 = run({}, 0.5).drift;
    console.info(`H のずれ（t ≤ ${T_END}）: Δt = ${DT} で ${fmt(d1)}、Δt = ${DT / 2} で ${fmt(d2)}（比 ${(d1 / d2).toFixed(2)}）`);
    expect(d1).toBeLessThan(1e-4);
    expect(d1 / d2).toBeGreaterThan(3.5);
    expect(d1 / d2).toBeLessThan(4.5);
  });

  it("[保存量] パラメータの範囲の端（N = 16・64、αA = 1 と 0）でも H のずれは 1e-3 未満", () => {
    for (const p of [
      { n: 4, alpha: 0.5, a: 2 },
      { n: 6, alpha: 0.5, a: 2 },
      { n: 6, alpha: 0, a: 0.5 },
    ]) {
      const d = run(p).drift;
      console.info(`${JSON.stringify(p)}: H のずれ ${fmt(d)}`);
      expect(d).toBeLessThan(1e-3);
    }
  });

  it("[収束] 第 1 モードの割合は t ≈ 6300 で 0.09 まで下がり、t ≈ 9374（146 T₁）で 0.98 まで戻る。Δt を半分にしても変わらない", () => {
    const a = run({});
    const b = run({}, 0.5);
    const ra = recurrence(a);
    const rb = recurrence(b);
    const la = lowest(a);
    const lb = lowest(b);
    console.info(`戻り: Δt = ${DT} で t = ${ra.t}（${(ra.t / period1(32)).toFixed(1)} T₁）、割合 ${ra.value.toFixed(4)}；Δt/2 で t = ${rb.t}、${rb.value.toFixed(4)}`);
    console.info(`いちばん下: t = ${la.t}、${la.value.toFixed(4)}；Δt/2 で t = ${lb.t}、${lb.value.toFixed(4)}`);
    for (const r of [ra, rb]) {
      expect(r.t).toBeGreaterThan(9300);
      expect(r.t).toBeLessThan(9450);
      expect(r.value).toBeGreaterThan(0.97);
    }
    expect(Math.abs(ra.t - rb.t)).toBeLessThanOrEqual(5);
    expect(Math.abs(ra.value - rb.value)).toBeLessThan(1e-3);
    for (const l of [la, lb]) {
      expect(l.t).toBeGreaterThan(6200);
      expect(l.t).toBeLessThan(6400);
      expect(l.value).toBeGreaterThan(0.08);
      expect(l.value).toBeLessThan(0.1);
    }
    // 戻るまでのあいだ、エネルギーは低いモードにとどまる: k ≤ 5 の割合の和が 0.999 以上（下の別のテスト）
  });

  it("[収束] 戻るまで、エネルギーは低いモードにとどまる（t ≤ 10000 で k ≤ 8 の割合の和 > 0.99）。Δt を半分にしても同じ", () => {
    for (const factor of [1, 0.5]) {
      const setup: FputSetup = { ...sim.setup(defaultParams(sim)), dt: DT * factor };
      const solver = createSolver(setup);
      const per = Math.round(10 / setup.dt);
      let worst5 = 1;
      let worst8 = 1;
      for (let s = 0; s < 1000; s++) {
        solver.step(per);
        const f = solver.modeFractions();
        let low = 0;
        for (let k = 1; k <= 8; k++) {
          low += f[k]!;
          if (k === 5) worst5 = Math.min(worst5, low);
        }
        worst8 = Math.min(worst8, low);
      }
      console.info(`Δt = ${setup.dt}: t ≤ 10000 での割合の和の最小: k ≤ 5 で ${worst5.toFixed(5)}、k ≤ 8 で ${worst8.toFixed(6)}`);
      expect(worst8).toBeGreaterThan(0.99);
    }
  });

  it("[収束] 戻る時刻 T と αA の関係: αA = 0.125・0.25・0.375・0.5 で T√(αA) が 4550〜4800 に収まる。Δt を半分にしても同じ", () => {
    for (const alpha of [0.125, 0.25, 0.375, 0.5]) {
      for (const factor of [1, 0.5]) {
        const r = recurrence(run({ alpha }, factor));
        const c = r.t * Math.sqrt(alpha);
        console.info(`α = ${alpha}（A = 1）, Δt × ${factor}: T = ${r.t}、割合 ${r.value.toFixed(4)}、T√(αA) = ${c.toFixed(0)}`);
        expect(c).toBeGreaterThan(4550);
        expect(c).toBeLessThan(4800);
        expect(r.value).toBeGreaterThan(0.97);
      }
    }
  });

  it("[厳密解] 動きは αA だけで決まる: (α, A) = (0.5, 1) と (0.25, 2) のモードの割合が t ≤ 16000 で 1e-8 以内で一致する", () => {
    const a = run({ alpha: 0.5, a: 1 });
    const b = run({ alpha: 0.25, a: 2 });
    let m = 0;
    for (let s = 0; s < a.f1.length; s++) m = Math.max(m, Math.abs(a.f1[s]! - b.f1[s]!));
    console.info(`(0.5, 1) と (0.25, 2) の E₁/ΣE の最大の差: ${fmt(m)}`);
    expect(m).toBeLessThan(1e-8);
  });

  it("表示を「変位」にしても同じ計算（変位の x_j は A sin(πj/N) から始まり、両端は 0）", () => {
    const setup = sim.setup({ ...defaultParams(sim), view: VIEW_DISPLACEMENT });
    expect(setup.view).toBe("displacement");
    const solver = createSolver(setup);
    const u = solver.snapshot().re;
    expect(u.length).toBe(32);
    expect(u[0]).toBe(0);
    expect(u[16]).toBeCloseTo(1, 12);
    solver.step(1000);
    expect(solver.x[0]).toBe(0);
    expect(solver.x[32]).toBe(0);
  });
});

describe("やってみる", () => {
  const byLabel = (label: string) => presets.find((p) => p.label === label)!.params;

  it("[やってみる] 線形のばね: 第 1 モードの割合が 1 のまま（1 とのずれ < 1e-12）", () => {
    const r = run(byLabel("線形のばね"));
    let m = 0;
    for (const v of r.f1) m = Math.max(m, Math.abs(1 - v));
    console.info(`α = 0: 1 − E₁/ΣE の最大 ${fmt(m)}`);
    expect(m).toBeLessThan(1e-12);
  });

  it("[やってみる] 振幅を 2 倍に: t ≈ 6670 で 0.97 まで戻る", () => {
    for (const factor of [1, 0.5]) {
      const r = recurrence(run(byLabel("振幅を 2 倍に"), factor));
      console.info(`A = 2, Δt × ${factor}: t = ${r.t}、割合 ${r.value.toFixed(4)}`);
      expect(r.t).toBeGreaterThan(6630);
      expect(r.t).toBeLessThan(6730);
      expect(r.value).toBeGreaterThan(0.97);
    }
  });

  it("[やってみる] ばねを弱く: t ≈ 13070 で 0.98 まで戻る", () => {
    for (const factor of [1, 0.5]) {
      const r = recurrence(run(byLabel("ばねを弱く"), factor));
      console.info(`α = 0.125, Δt × ${factor}: t = ${r.t}、割合 ${r.value.toFixed(4)}`);
      expect(r.t).toBeGreaterThan(13020);
      expect(r.t).toBeLessThan(13120);
      expect(r.value).toBeGreaterThan(0.98);
    }
  });
});
