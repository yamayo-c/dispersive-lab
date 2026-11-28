import { describe, expect, it } from "vitest";
import { mass, relativeDrift, schrodingerEnergy } from "../../../lib/conserved";
import { relativeL2Error } from "../../../lib/norms";
import { createSolver, defaultParams, sampleExact, totalSteps, type SchrodingerSetup } from "../../../lib/simulation";
import { FFT } from "../../../solvers/fft";
import { makeGrid, type ComplexField } from "../../../solvers/grid";
import sim, { ALPHA, DT, KAPPA, akhmediev, breatherGrowth, breatherWavenumber, growthRate, peregrine } from "./sim";
import presets from "./presets";

/** ページと同じ設定（格子点の数・時間刻みは変えられる） */
function setupFor(a: number, opts: { n?: number; dtFactor?: number } = {}): SchrodingerSetup {
  const base = sim.setup({ a });
  return { ...base, grid: { ...base.grid, n: opts.n ?? base.grid.n }, dt: base.dt * (opts.dtFactor ?? 1) };
}

/** ピーク（s = T）と終わり（s = 2T）の解を返す */
function run(a: number, opts: { n?: number; dtFactor?: number } = {}) {
  const setup = setupFor(a, opts);
  const solver = createSolver(setup);
  const u0 = solver.snapshot();
  const total = totalSteps(setup);
  solver.step(total / 2);
  const tPeak = solver.t;
  const uPeak = solver.snapshot();
  solver.step(total / 2);
  return { setup, u0, tPeak, uPeak, tEnd: solver.t, uEnd: solver.snapshot() };
}

function maxAbs(u: ComplexField): number {
  let m = 0;
  for (let j = 0; j < u.re.length; j++) m = Math.max(m, Math.hypot(u.re[j]!, u.im[j]!));
  return m;
}

/** max_x | |u| − 1 |（平面波からの離れ具合） */
function deviationFromPlaneWave(u: ComplexField): number {
  let m = 0;
  for (let j = 0; j < u.re.length; j++) m = Math.max(m, Math.abs(Math.hypot(u.re[j]!, u.im[j]!) - 1));
  return m;
}

const DEFAULT_A = defaultParams(sim).a!;
/** 既定値と範囲の端（a ≤ 3/8 では Ω の倍数のうち不安定なのは Ω だけ、a > 3/8 では 2Ω も不安定） */
const A_VALUES = [0.05, 0.1, DEFAULT_A, 0.35, 0.45];

describe("変調不安定性と Akhmediev ブリーザー", () => {
  it("[厳密解] 式の確認: 差分で代入した残差が h² で消え、t = 0 の最大値が 1 + 2√(2a)、a → 1/2 で Peregrine 解に近づく", () => {
    for (const a of [0.1, 0.25, 0.45]) {
      const res = (h: number) => {
        let m = 0;
        for (const [x, t] of [[0.3, -0.7], [0.1, 0.2], [1.1, 1.5]] as const) {
          const u = akhmediev(a, x, t);
          const ut = [0, 1].map((i) => (akhmediev(a, x, t + h)[i]! - akhmediev(a, x, t - h)[i]!) / (2 * h));
          const uxx = [0, 1].map((i) => (akhmediev(a, x + h, t)[i]! - 2 * u[i]! + akhmediev(a, x - h, t)[i]!) / (h * h));
          const r2 = u[0] * u[0] + u[1] * u[1];
          // i u_t + (1/2) u_xx + |u|²u の実部と虚部
          const re = -ut[1]! + ALPHA * uxx[0]! + KAPPA * r2 * u[0];
          const im = ut[0]! + ALPHA * uxx[1]! + KAPPA * r2 * u[1];
          m = Math.max(m, Math.hypot(re, im));
        }
        return m;
      };
      const r1 = res(1e-3);
      const r2 = res(5e-4);
      console.info(`modulational-instability a = ${a}: 残差 ${r1.toExponential(2)} → ${r2.toExponential(2)}（比 ${(r1 / r2).toFixed(2)}）`);
      expect(r1 / r2).toBeGreaterThan(3.5);
      expect(r1).toBeLessThan(1e-4);
      const peak = Math.hypot(...akhmediev(a, 0, 0));
      expect(Math.abs(peak - (1 + 2 * Math.sqrt(2 * a)))).toBeLessThan(1e-13);
      expect(Math.abs(breatherGrowth(a) - growthRate(breatherWavenumber(a)))).toBeLessThan(1e-14);
    }
    // a → 1/2 で Peregrine 解に近づく（|x|, |t| ≤ 2 での最大の差）
    let prev = Infinity;
    for (const a of [0.49, 0.499, 0.4999]) {
      let m = 0;
      for (let x = -2; x <= 2; x += 0.25) for (let t = -2; t <= 2; t += 0.25) {
        const u = akhmediev(a, x, t);
        const v = peregrine(x, t);
        m = Math.max(m, Math.hypot(u[0] - v[0], u[1] - v[1]));
      }
      console.info(`modulational-instability a = ${a}: Peregrine 解との最大の差 ${m.toExponential(2)}`);
      expect(m).toBeLessThan(prev / 5);
      prev = m;
    }
    expect(prev).toBeLessThan(1e-2);
  });

  it("[厳密解] 既定値と範囲の端で、ピーク（s = T）と終わり（s = 2T）の数値解が Akhmediev ブリーザーと一致する", () => {
    for (const a of A_VALUES) {
      const r = run(a);
      const ePeak = relativeL2Error(r.setup.grid, r.uPeak, sampleExact(r.setup, r.tPeak)!);
      const eEnd = relativeL2Error(r.setup.grid, r.uEnd, sampleExact(r.setup, r.tEnd)!);
      console.info(`modulational-instability a = ${a}: 相対 L² 誤差 ピーク ${ePeak.toExponential(3)}, 終わり ${eEnd.toExponential(3)}`);
      // 既定値（a = 0.25）は 3e-5、範囲全体（a = 0.45 では高調波 2Ω も不安定で誤差が育つ）は 1e-3
      const tol = a === DEFAULT_A ? 3e-5 : 1e-3;
      expect(ePeak, `a = ${a}`).toBeLessThan(tol);
      expect(eEnd, `a = ${a}`).toBeLessThan(tol);
    }
  });

  it("[収束] 時間刻みを半分にすると Akhmediev ブリーザーとの誤差がおよそ 1/4 になる（Strang 分割の 2 次精度）", () => {
    for (const a of [0.25, 0.45]) {
      const e = (f: number) => {
        const r = run(a, { dtFactor: f });
        return relativeL2Error(r.setup.grid, r.uEnd, sampleExact(r.setup, r.tEnd)!);
      };
      const e1 = e(1);
      const e2 = e(0.5);
      console.info(`modulational-instability a = ${a}: 誤差 ${e1.toExponential(3)} → ${e2.toExponential(3)}, 比 ${(e1 / e2).toFixed(4)}`);
      expect(e1 / e2).toBeGreaterThan(3.6);
      expect(e1 / e2).toBeLessThan(4.4);
    }
  });

  it("[収束] 格子点・時間刻みを半分にしても「s = T に高さ 1 + 2√(2a) の山が立ち、s = 2T で平面波に戻る」は変わらない", () => {
    for (const a of A_VALUES) {
      for (const opts of [{}, { n: 128 }, { dtFactor: 0.5 }]) {
        const r = run(a, opts);
        const h = maxAbs(r.uPeak);
        const back = deviationFromPlaneWave(r.uEnd);
        const backExact = deviationFromPlaneWave(sampleExact(r.setup, r.tEnd)!);
        const start = deviationFromPlaneWave(r.u0);
        console.info(`modulational-instability a = ${a} ${JSON.stringify(opts)}: ピーク ${h.toFixed(5)}（理論 ${(1 + 2 * Math.sqrt(2 * a)).toFixed(5)}）, 終わり ${back.toExponential(3)}（厳密 ${backExact.toExponential(3)}）, 始め ${start.toExponential(3)}`);
        const label = `a = ${a}, ${JSON.stringify(opts)}`;
        const theory = 1 + 2 * Math.sqrt(2 * a);
        // s = T に高さ 1 + 2√(2a) の山（x = 0 は格子点）
        expect(Math.abs(h - theory) / theory, label).toBeLessThan(1e-4);
        // s = 2T には始め（s = 0）と同じ程度まで平面波に戻る
        expect(Math.abs(back - backExact) / backExact, label).toBeLessThan(0.1);
        expect(Math.abs(backExact - start) / start, label).toBeLessThan(1e-2);
        expect(back, label).toBeLessThan(0.05);
      }
    }
  });

  it("[保存量] 質量 M = L、エネルギー E = −L/2 と一致し、時間によらない", () => {
    for (const a of A_VALUES) {
      const r = run(a);
      const L = r.setup.grid.length;
      const g = r.setup.grid;
      const eq = r.setup.equation;
      const m0 = mass(g, r.u0);
      const e0 = schrodingerEnergy(g, r.u0, eq);
      const dM = Math.max(relativeDrift(mass(g, r.uPeak), m0), relativeDrift(mass(g, r.uEnd), m0));
      const dE = Math.max(relativeDrift(schrodingerEnergy(g, r.uPeak, eq), e0), relativeDrift(schrodingerEnergy(g, r.uEnd, eq), e0));
      console.info(`modulational-instability a = ${a}: 理論値との差 M ${Math.abs(m0 - L).toExponential(2)}, E ${Math.abs(e0 + L / 2).toExponential(2)}; 相対変化 M ${dM.toExponential(2)}, E ${dE.toExponential(2)}`);
      expect(Math.abs(m0 - L)).toBeLessThan(1e-12);
      expect(Math.abs(e0 + L / 2)).toBeLessThan(1e-12);
      expect(dM).toBeLessThan(1e-12);
      expect(dE).toBeLessThan(5e-5);
    }
  });

  it("[厳密解] 平面波に加えた小さな揺らぎ ε cos(Kx) の成長率が σ(K) = K√(1 − K²/4) と一致する", () => {
    const eps = 1e-9;
    for (const K of [0.5, 1, Math.SQRT2, 1.8, 2.5]) {
      const L = (2 * Math.PI) / K;
      const setup: SchrodingerSetup = {
        kind: "schrodinger",
        grid: makeGrid(64, L),
        equation: { alpha: ALPHA, kappa: KAPPA },
        dt: DT,
        stepsPerFrame: 1,
        tEnd: 1,
        initial: (x) => [1 + eps * Math.cos(K * x), 0],
      };
      const solver = createSolver(setup);
      const fft = new FFT(setup.grid.n);
      const amp = () => {
        const u = solver.snapshot();
        const re = u.re.slice();
        const im = u.im.slice();
        fft.forward(re, im);
        const n = setup.grid.n;
        return Math.sqrt((re[1]! ** 2 + im[1]! ** 2 + re[n - 1]! ** 2 + im[n - 1]! ** 2) / 2) / n;
      };
      const sigma = growthRate(K);
      if (sigma > 0) {
        const t1 = 6 / sigma;
        const t2 = t1 + 4 / sigma;
        solver.step(Math.round(t1 / DT));
        const s1 = solver.t;
        const A1 = amp();
        solver.step(Math.round((t2 - s1) / DT));
        const A2 = amp();
        const measured = Math.log(A2 / A1) / (solver.t - s1);
        console.info(`modulational-instability K = ${K.toFixed(4)}: 成長率 ${measured.toFixed(6)}（σ(K) = ${sigma.toFixed(6)}, 差 ${Math.abs(measured - sigma).toExponential(2)}）, 振幅 ${A1.toExponential(2)} → ${A2.toExponential(2)}`);
        expect(Math.abs(measured - sigma), `K = ${K}`).toBeLessThan(1e-5);
      } else {
        let m = 0;
        for (let i = 0; i < 200; i++) {
          solver.step(100);
          m = Math.max(m, amp());
        }
        console.info(`modulational-instability K = ${K}: t ≤ 20 の振幅の最大 ${(m / (eps / 2)).toFixed(4)} × ε/2`);
        expect(m / (eps / 2)).toBeLessThan(1.01);
      }
    }
  });
});

describe("やってみる", () => {
  const aOf = (label: string) => presets.find((p) => p.label === label)!.params.a!;

  it("[やってみる] 低い山: a = 0.05 の山の高さが 1 + 2√(2a) ≈ 1.63（相対 1e-4 以内）で、s = 2T に平面波に戻る（max | |u| − 1 | < 0.05）", () => {
    const a = aOf("低い山");
    const r = run(a);
    const h = maxAbs(r.uPeak);
    const theory = 1 + 2 * Math.sqrt(2 * a);
    const back = deviationFromPlaneWave(r.uEnd);
    console.info(`modulational-instability 低い山（a = ${a}）: 山 ${h.toFixed(5)}（理論 ${theory.toFixed(5)}）, 終わり ${back.toExponential(2)}`);
    expect(Math.abs(h - theory) / theory).toBeLessThan(1e-4);
    expect(Math.abs(theory - 1.63)).toBeLessThan(0.005);
    expect(back).toBeLessThan(0.05);
  });

  it("[やってみる] Peregrine に近づく: a = 0.45 の山の高さが 1 + 2√(2a) ≈ 2.90（相対 1e-4 以内。a = 1/2 なら 3）で、s = 2T に平面波に戻る（max | |u| − 1 | < 0.05）", () => {
    const a = aOf("Peregrine に近づく");
    const r = run(a);
    const h = maxAbs(r.uPeak);
    const theory = 1 + 2 * Math.sqrt(2 * a);
    const back = deviationFromPlaneWave(r.uEnd);
    console.info(`modulational-instability Peregrine に近づく（a = ${a}）: 山 ${h.toFixed(5)}（理論 ${theory.toFixed(5)}）, 終わり ${back.toExponential(2)}`);
    expect(Math.abs(h - theory) / theory).toBeLessThan(1e-4);
    expect(Math.abs(theory - 2.9)).toBeLessThan(0.005);
    expect(1 + 2 * Math.sqrt(2 * 0.5)).toBe(3);
    expect(back).toBeLessThan(0.05);
  });
});
