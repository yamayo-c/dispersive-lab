import { describe, expect, it } from "vitest";
import { mass, relativeDrift } from "../../../lib/conserved";
import { l2Norm, relativeL2Error } from "../../../lib/norms";
import { createSolver, defaultParams, sampleExact, totalSteps, type LinearSetup } from "../../../lib/simulation";
import { presetValues } from "../../../site/presets";
import { FFT, wavenumbers } from "../../../solvers/fft";
import { gridPoints, gridSpacing, type ComplexField, type Grid1D } from "../../../solvers/grid";
import presets from "./presets";
import sim, { MODELS, model, phaseVelocity } from "./sim";

const KS = [0.5, 1, 1.5, 2, 2.5, 3];
const EQS = MODELS.map((_, i) => i);

function setupOf(params: Record<string, number>): LinearSetup {
  const s = sim.setup({ ...defaultParams(sim), ...params });
  if (s.kind !== "linear") throw new Error("線形の設定のはず");
  return s;
}

/** ページと同じ設定で tEnd まで計算する */
function run(params: Record<string, number>) {
  const setup = setupOf(params);
  const solver = createSolver(setup);
  const u0 = solver.snapshot();
  solver.step(totalSteps(setup));
  return { setup, solver, u0, u: solver.snapshot() };
}

/**
 * 数値解から ω を測る: x = 0 での位相 arg u(0, t) をコマごとに追い（2π の跳びをつないで）、
 * t = tEnd までに回った角度を時間で割る。平面波 e^{i(kx − ωt)} なら arg u(0, t) = −ωt。
 */
function measureOmega(params: Record<string, number>): number {
  const setup = setupOf(params);
  const solver = createSolver(setup);
  const j0 = gridPoints(setup.grid).findIndex((x) => Math.abs(x) < 1e-12);
  expect(j0).toBeGreaterThanOrEqual(0);
  const argAt = () => {
    const u = solver.snapshot();
    return Math.atan2(u.im[j0]!, u.re[j0]!);
  };
  let prev = argAt();
  let total = 0;
  const frames = totalSteps(setup) / setup.stepsPerFrame;
  for (let f = 0; f < frames; f++) {
    solver.step(setup.stepsPerFrame);
    const a = argAt();
    let d = a - prev;
    // 1 コマで回る角度は |ω|·0.02 ≤ 0.54 < π なので、跳びは 2π の倍数として外せる
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    total += d;
    prev = a;
  }
  return -total / solver.t;
}

/** Fourier 空間で (ik)^p を掛けた ∂_x^p u */
function derivative(grid: Grid1D, u: ComplexField, p: number, fft: FFT): ComplexField {
  const re = u.re.slice();
  const im = u.im.slice();
  fft.forward(re, im);
  const k = wavenumbers(grid.n, grid.length);
  const [cr, ci] = ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const)[p % 4]!;
  for (let j = 0; j < grid.n; j++) {
    const kp = k[j]! ** p;
    const a = re[j]! * kp;
    const b = im[j]! * kp;
    re[j] = a * cr - b * ci;
    im[j] = a * ci + b * cr;
  }
  fft.inverse(re, im);
  return { re, im };
}

/** 時刻 t のページの解 */
function solutionAt(setup: LinearSetup, t: number): ComplexField {
  const s = createSolver({ ...setup, dt: t });
  s.step(1);
  return s.snapshot();
}

/**
 * ページの方程式に解を代入した残差 ‖残差‖ / ‖時間微分の項‖（時間微分は刻み h の中心差分）。
 * Klein–Gordon は時間 2 階なので、画面に描く実部 Re u を実数の方程式 u_tt − u_xx + u = 0 に代入する。
 */
function residual(eq: number, setup: LinearSetup, t: number, h: number): number {
  const g = setup.grid;
  const fft = new FFT(g.n);
  const u = solutionAt(setup, t);
  const up = solutionAt(setup, t + h);
  const um = solutionAt(setup, t - h);
  const n = g.n;
  const res: ComplexField = { re: new Float64Array(n), im: new Float64Array(n) };
  /** 時間微分の項（u_t か u_tt）。残差をこの大きさで割る */
  const dt: ComplexField = { re: new Float64Array(n), im: new Float64Array(n) };
  const ut = (j: number) => [(up.re[j]! - um.re[j]!) / (2 * h), (up.im[j]! - um.im[j]!) / (2 * h)] as const;
  if (eq === 0) {
    // i u_t + u_xx
    const uxx = derivative(g, u, 2, fft);
    for (let j = 0; j < n; j++) {
      const [a, b] = ut(j);
      dt.re[j] = a;
      dt.im[j] = b;
      res.re[j] = -b + uxx.re[j]!;
      res.im[j] = a + uxx.im[j]!;
    }
  } else if (eq === 1 || eq === 3) {
    // u_t + u_xxx（Airy）、u_t + u_x（移流）
    const d = derivative(g, u, eq === 1 ? 3 : 1, fft);
    for (let j = 0; j < n; j++) {
      const [a, b] = ut(j);
      dt.re[j] = a;
      dt.im[j] = b;
      res.re[j] = a + d.re[j]!;
      res.im[j] = b + d.im[j]!;
    }
  } else {
    // u_tt − u_xx + u（Re u について）
    const re = { re: u.re, im: new Float64Array(n) };
    const uxx = derivative(g, re, 2, fft);
    for (let j = 0; j < n; j++) {
      const utt = (up.re[j]! - 2 * u.re[j]! + um.re[j]!) / (h * h);
      dt.re[j] = utt;
      res.re[j] = utt - uxx.re[j]! + u.re[j]!;
    }
  }
  return l2Norm(g, res) / l2Norm(g, dt);
}

describe("分散関係: 平面波を入れて ω(k) を読む", () => {
  it("[厳密解] 4 つの方程式とすべての波数 k で、t = tEnd の解が平面波 e^{i(kx − ω(k)t)} と一致する", () => {
    let worst = 0;
    for (const eq of EQS) {
      for (const k of KS) {
        const { setup, solver, u } = run({ eq, k });
        worst = Math.max(worst, relativeL2Error(setup.grid, u, sampleExact(setup, solver.t)!));
      }
    }
    console.info(`dispersion-relation: 平面波との相対 L² 誤差の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-12);
  });

  it("[厳密解] 数値解の x = 0 での位相の回り方から測った ω が、分散関係 ω(k) と一致する", () => {
    let worst = 0;
    const rows: string[] = [];
    for (const eq of EQS) {
      for (const k of KS) {
        const measured = measureOmega({ eq, k });
        const expected = model(eq).omega(k);
        worst = Math.max(worst, Math.abs(measured - expected) / Math.abs(expected));
        if (k === 2) rows.push(`${MODELS[eq]!.name}: ω(2) 実測 ${measured.toFixed(12)}, 式 ${expected.toFixed(12)}`);
      }
    }
    console.info(`dispersion-relation: ${rows.join(" / ")}。相対誤差の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-12);
  });

  it("[厳密解] 山の印（x = (ω/k)t）が、どのコマでも Re u の山（Re u ≥ 0.999）の上にある", () => {
    let worst = Infinity;
    for (const eq of EQS) {
      for (const k of KS) {
        const setup = setupOf({ eq, k });
        const solver = createSolver(setup);
        const x = gridPoints(setup.grid);
        const dx = gridSpacing(setup.grid);
        const frames = totalSteps(setup) / setup.stepsPerFrame;
        for (let f = 0; f <= frames; f++) {
          if (f > 0) solver.step(setup.stepsPerFrame);
          const m = setup.markers!(solver.t)[0]!;
          const j = ((Math.round((m.x - x[0]!) / dx) % x.length) + x.length) % x.length;
          worst = Math.min(worst, solver.snapshot().re[j]!);
        }
      }
    }
    // 印と最寄りの格子点の距離は dx/2 以下なので、Re u ≥ cos(k·dx/2) ≥ cos(3·π/512) ≈ 0.99983
    console.info(`dispersion-relation: 山の印の位置での Re u の最小 = ${worst.toFixed(6)}`);
    expect(worst).toBeGreaterThan(0.999);
  });

  it("[保存量] 4 つの方程式とすべての波数 k で、質量 ∫|u|² の相対変化が 1e-13 未満", () => {
    let worst = 0;
    for (const eq of EQS) {
      for (const k of KS) {
        const { setup, u0, u } = run({ eq, k });
        worst = Math.max(worst, relativeDrift(mass(setup.grid, u), mass(setup.grid, u0)));
      }
    }
    console.info(`dispersion-relation: 質量の相対変化の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-13);
  });

  it("[収束] 解をページの方程式に代入すると、残差は時間の差分の誤差だけで、刻み h を半分にするたび 1/4 になる", () => {
    const rows: string[] = [];
    for (const eq of EQS) {
      for (const k of [1, 3]) {
        const setup = setupOf({ eq, k });
        const r = [4e-3, 2e-3, 1e-3].map((h) => residual(eq, setup, 2.5, h));
        const orders = r.slice(1).map((e, i) => Math.log2(r[i]! / e));
        for (const o of orders) expect(o, `${MODELS[eq]!.equation}, k = ${k}`).toBeCloseTo(2, 1);
        expect(r[2]!, `${MODELS[eq]!.equation}, k = ${k}`).toBeLessThan(1e-3);
        if (k === 3) rows.push(`${MODELS[eq]!.equation}: 残差 ${r.map((v) => v.toExponential(2)).join(" → ")}`);
      }
    }
    console.info(`dispersion-relation（k = 3）: ${rows.join(" / ")}`);
  });

  it("[収束] 格子点を半分（N = 256）にしても、平面波との誤差は 1e-12 未満のまま", () => {
    let worst = 0;
    for (const eq of EQS) {
      const base = setupOf({ eq, k: 3 });
      const coarse = { ...base, grid: { ...base.grid, n: base.grid.n / 2 } };
      const solver = createSolver(coarse);
      solver.step(totalSteps(coarse));
      worst = Math.max(worst, relativeL2Error(coarse.grid, solver.snapshot(), sampleExact(coarse, solver.t)!));
    }
    console.info(`dispersion-relation N = 256: 相対 L² 誤差の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-12);
  });
});

const preset = (label: string) => presets.find((p) => p.label === label)!;

describe("やってみる", () => {
  it("[やってみる] 波数を半分に: Schrödinger で k = 2 → 1 にすると、測った山の速さ ω/k が 2 → 1 になる", () => {
    const params = presetValues(preset("波数を半分に"), defaultParams(sim));
    expect(params.eq).toBe(0);
    const slow = measureOmega(params) / params.k!;
    const fast = measureOmega(defaultParams(sim)) / defaultParams(sim).k!;
    console.info(`dispersion-relation: 山の速さ k = 1 で ${slow.toFixed(12)}, k = 2 で ${fast.toFixed(12)}`);
    expect(Math.abs(slow - 1)).toBeLessThan(1e-12);
    expect(Math.abs(fast - 2)).toBeLessThan(1e-12);
  });

  it("[やってみる] 分散のない波: 移流ではどの波数でも、測った山の速さが 1", () => {
    const params = presetValues(preset("分散のない波"), defaultParams(sim));
    let worst = 0;
    for (const k of KS) worst = Math.max(worst, Math.abs(measureOmega({ ...params, k }) / k - 1));
    console.info(`dispersion-relation 移流: 山の速さと 1 の差の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-12);
  });

  it("[やってみる] Klein–Gordon: 測った山の速さはどの波数でも 1 より大きく、k = 2 で 1.12（√5/2）、k が小さいほど速い", () => {
    const params = presetValues(preset("Klein–Gordon"), defaultParams(sim));
    const speeds = KS.map((k) => measureOmega({ ...params, k }) / k);
    console.info(`dispersion-relation Klein–Gordon: 山の速さ ${speeds.map((v) => v.toFixed(4)).join(", ")}（k = ${KS.join(", ")}）`);
    for (const v of speeds) expect(v).toBeGreaterThan(1);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]!).toBeLessThan(speeds[i - 1]!);
    const at2 = speeds[KS.indexOf(2)]!;
    expect(Math.abs(at2 - Math.sqrt(5) / 2)).toBeLessThan(1e-12);
    expect(at2.toFixed(2)).toBe("1.12");
    expect(Math.abs(phaseVelocity(2, 2) - at2)).toBeLessThan(1e-12);
  });
});
