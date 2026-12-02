import { describe, expect, it } from "vitest";
import { relativeDrift } from "../../../lib/conserved";
import { advance, createSolver, defaultParams, totalSteps, type Schrodinger2DSetup } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";
import { besselK0, CubicNLS2D } from "../../../solvers/nls2d";
import { presetValues } from "../../../site/presets";
import presets from "./presets";
import sim, {
  A_ENERGY,
  A_MASS,
  blowupSolution,
  gaussianEnergy,
  gaussianMass,
  gaussianVariance,
  MASS_R,
  MOMENT_R,
  STOP_AT,
  T_GAUSS,
  TOWNES,
  townesShapeDifference,
  virialCheck,
} from "./sim";

/** 2 次元の計算は重いので、テストごとの上限を長めにする（CI では他のページの検証と CPU を分け合う） */
const LONG = 600_000;

/** ページの設定（格子点の数・時間刻みは変えられる） */
function setupFor(params: Record<string, number>, opts: { n?: number; dt?: number } = {}): Schrodinger2DSetup {
  const base = sim.setup({ ...defaultParams(sim), ...params });
  return { ...base, grid: { ...base.grid, n: opts.n ?? base.grid.n }, dt: opts.dt ?? base.dt };
}

interface Trace {
  /** 止まった時刻 */
  t: number;
  stopped: boolean;
  /** max|u| が level を初めて超えた時刻（隣のステップの間で線形補間）。超えなければ NaN */
  crossing: (level: number) => number;
  /** max|u| の最大と、終わりの値 */
  peakMax: number;
  peakFinal: number;
  /** max|u| が level を初めて超えたステップでの、縮めた形と Townes 解 R の差 */
  shapeAt: Map<number, number>;
  massDrift: number;
  /** virial 恒等式とのずれ（V(0) で割る）の最大 */
  virial: number;
  energyDrift: number;
}

/** 1 ステップずつ進め、max|u| と保存量・virial のずれを記録する（エネルギーは every ステップごと） */
function trace(setup: Schrodinger2DSetup, shapeLevels: readonly number[] = [], every = 10): Trace {
  const solver = createSolver(setup);
  const m0 = solver.mass();
  const e0 = solver.energy();
  const virial = setup.checks![0]!;
  const total = totalSteps(setup);
  const ts: number[] = [0];
  const peaks: number[] = [solver.supNorm()];
  const shapeAt = new Map<number, number>();
  let massDrift = 0;
  let vir = 0;
  let energyDrift = 0;
  let stopped = false;
  for (let s = 0; s < total && !stopped; s++) {
    stopped = advance(setup, solver, 1).stopped;
    const peak = solver.supNorm();
    for (const level of shapeLevels) {
      if (!shapeAt.has(level) && peak >= level) shapeAt.set(level, townesShapeDifference(solver));
    }
    ts.push(solver.t);
    peaks.push(peak);
    vir = Math.max(vir, Math.abs(virial.compute(solver, solver.t)));
    if ((s + 1) % every === 0 || stopped || s === total - 1) {
      massDrift = Math.max(massDrift, relativeDrift(solver.mass(), m0));
      energyDrift = Math.max(energyDrift, relativeDrift(solver.energy(), e0));
    }
  }
  return {
    t: solver.t,
    stopped,
    crossing: (level) => {
      for (let i = 1; i < peaks.length; i++) {
        if (peaks[i]! >= level) {
          const a = peaks[i - 1]!;
          const b = peaks[i]!;
          return ts[i - 1]! + ((ts[i]! - ts[i - 1]!) * (level - a)) / (b - a);
        }
      }
      return Number.NaN;
    },
    peakMax: Math.max(...peaks),
    peakFinal: peaks[peaks.length - 1]!,
    shapeAt,
    massDrift,
    virial: vir,
    energyDrift,
  };
}

/** 擬等角変換の爆発解（T = 1）を L = 30 の格子で t まで解いたときの 2 次元の相対 L² 誤差 */
function blowupError(n: number, dt: number, t: number): number {
  const s = new CubicNLS2D(makeGrid(n, 30), { alpha: 1, kappa: 1 }, dt);
  s.setFunction((x, y) => blowupSolution(x, y, 0));
  s.step(Math.round(t / dt));
  return s.relativeErrorTo((x, y) => blowupSolution(x, y, s.t));
}

describe("Townes 解 R と、解析的な値", () => {
  it("[厳密解] R は ΔR − R + R³ = 0 を満たし、R(0)・M[R]・∫|y|²R² が文献の値と合う。Pohozaev の恒等式 ∫|∇R|² = ½∫R⁴ = M[R]", () => {
    // 動径の方程式 R'' + R'/r − R + R³ = 0 の残差（R'' は表の R' を中心差分して求める）
    let residual = 0;
    const d = 1e-4;
    for (let r = 0.25; r < 12; r += 0.05) {
      const r2 = (TOWNES.derivative(r + d) - TOWNES.derivative(r - d)) / (2 * d);
      const R = TOWNES.value(r);
      residual = Math.max(residual, Math.abs(r2 + TOWNES.derivative(r) / r - R + R * R * R));
    }
    const { gradient, l4 } = (() => {
      // townesIntegrals と同じ値を sim.ts からも読めることを確かめる
      const s = new CubicNLS2D(makeGrid(256, 20), { alpha: 1, kappa: 1 }, 1e-3);
      s.setFunction((x, y) => [TOWNES.value(Math.hypot(x, y)), 0]);
      return { gradient: s.gradientNormSquared(), l4: s.l4Power4(), mass: s.mass() };
    })();
    console.info(
      `nls-2d R(0) = ${TOWNES.center.toFixed(9)}, M[R] = ${MASS_R.toFixed(9)} (= 2π × ${(MASS_R / (2 * Math.PI)).toFixed(7)}), ∫|y|²R² = ${MOMENT_R.toFixed(7)}, ` +
        `格子上の ∫|∇R|² = ${gradient.toFixed(9)}, ½∫R⁴ = ${(l4 / 2).toFixed(9)}, 残差 ${residual.toExponential(2)}, 裾のつなぎの R' のずれ ${TOWNES.matchSlopeMismatch.toExponential(2)}`,
    );
    expect(residual).toBeLessThan(1e-6);
    expect(TOWNES.matchSlopeMismatch).toBeLessThan(1e-8);
    // 文献の値: R(0) ≈ 2.20620086、M[R] = 2π × 1.86225（Fibich 2015 の Townes 解の値と同じ）
    expect(Math.abs(TOWNES.center - 2.2062009)).toBeLessThan(1e-6);
    expect(Math.abs(MASS_R / (2 * Math.PI) - 1.862255)).toBeLessThan(1e-6);
    // Pohozaev: 2 次元の立方では ∫|∇R|² = ½∫R⁴ = ∫R²（格子 N = 256、L = 20 の上で）
    expect(Math.abs(gradient - MASS_R) / MASS_R).toBeLessThan(1e-9);
    expect(Math.abs(l4 / 2 - MASS_R) / MASS_R).toBeLessThan(1e-9);
    // 裾 R ≈ c K₀(r)（K₀ の値を 1 点で確かめる。K₀(1) = 0.42102443824070834）
    expect(Math.abs(besselK0(1) - 0.42102443824070834)).toBeLessThan(1e-15);
  });

  it("[厳密解] Gauss 型 A e^{−|x|²} と爆発解の M・H・V(0) が格子上の値と一致する。しきい値の振幅 A = 2.7293、2√2", () => {
    for (const a of [2.5, 2.8, 3.2]) {
      const s = createSolver(setupFor({ mode: 0, a }));
      expect(relativeDrift(s.mass(), gaussianMass(a))).toBeLessThan(1e-12);
      expect(Math.abs(s.energy() - gaussianEnergy(a))).toBeLessThan(1e-10);
      expect(relativeDrift(s.variance(), gaussianVariance(a))).toBeLessThan(1e-12);
    }
    const b = createSolver(setupFor({ mode: 1 }));
    console.info(`nls-2d 爆発解: M = ${b.mass().toFixed(9)}, H = ${b.energy().toFixed(9)}（¼∫|y|²R² = ${(MOMENT_R / 4).toFixed(9)}）, V(0) = ${b.variance().toFixed(9)}`);
    expect(relativeDrift(b.mass(), MASS_R)).toBeLessThan(1e-9);
    expect(Math.abs(b.energy() - MOMENT_R / 4)).toBeLessThan(1e-6);
    expect(relativeDrift(b.variance(), MOMENT_R)).toBeLessThan(1e-9);
    expect(Math.abs(A_MASS - 2.7293)).toBeLessThan(1e-4);
    expect(Math.abs(gaussianMass(A_MASS) - MASS_R)).toBeLessThan(1e-12);
    expect(Math.abs(gaussianEnergy(A_ENERGY))).toBeLessThan(1e-12);
  });
});

describe("擬等角変換の厳密な爆発解", { timeout: LONG }, () => {
  it("[厳密解] L = 30、N = 256、Δt = 1e-3 で t = 0.5 の相対 L² 誤差が 1e-4 未満。ページの設定では打ち切るまで 1e-3 未満", () => {
    const e1 = blowupError(256, 1e-3, 0.5);
    console.info(`nls-2d 爆発解 t = 0.5: Δt = 1e-3 の誤差 ${e1.toExponential(3)}`);
    expect(e1).toBeLessThan(1e-4);

    const setup = setupFor({ mode: 1 });
    const solver = createSolver(setup);
    const ex = setup.exact!;
    let worst = 0;
    let stopped = false;
    while (!stopped && solver.t < setup.tEnd - 1e-12) {
      stopped = advance(setup, solver, 50).stopped;
      worst = Math.max(worst, solver.relativeErrorTo((x, y) => ex(x, y, solver.t)));
    }
    console.info(`nls-2d 爆発解（ページの設定）: t = ${solver.t.toFixed(4)} で打ち切り、max|u| = ${solver.supNorm().toFixed(3)}、誤差の最大 ${worst.toExponential(3)}`);
    expect(stopped).toBe(true);
    expect(worst).toBeLessThan(1e-3);
  });

  it("[収束] 爆発解との誤差は Δt を半分にすると 1/4 になる（Strang 分割の 2 次）", () => {
    const e1 = blowupError(256, 1e-3, 0.5);
    const e2 = blowupError(256, 5e-4, 0.5);
    console.info(`nls-2d 爆発解 t = 0.5: Δt = 1e-3, 5e-4 の誤差 ${e1.toExponential(3)}, ${e2.toExponential(3)}（比 ${(e1 / e2).toFixed(4)}）`);
    expect(Math.abs(e1 / e2 - 4)).toBeLessThan(0.4);
  });
});

describe("Gauss 型の初期値", { timeout: LONG }, () => {
  it("[保存量] A = 3.0（H < 0）で打ち切るまで、質量のずれ 1e-11 未満、virial 恒等式とのずれ 1e-4 未満、エネルギーのずれ 1e-2 未満", () => {
    const r = trace(setupFor({ mode: 0, a: 3 }));
    console.info(
      `nls-2d A = 3.0: t = ${r.t.toFixed(4)} で打ち切り、質量 ${r.massDrift.toExponential(2)}、virial ${r.virial.toExponential(2)}、エネルギー ${r.energyDrift.toExponential(2)}`,
    );
    expect(r.stopped).toBe(true);
    expect(r.massDrift).toBeLessThan(1e-11);
    expect(r.virial).toBeLessThan(1e-4);
    expect(r.energyDrift).toBeLessThan(1e-2);
  });

  it("[収束] A = 3.0: 格子点を倍・時間刻みを半分にしても、max|u| が 4・6・8 を超える時刻は 1e-4 以内で揃い、縮めた形は R に近づいていく", () => {
    const levels = [4, 6, 8];
    const coarse = trace(setupFor({ mode: 0, a: 3 }), levels);
    const fine = trace(setupFor({ mode: 0, a: 3 }, { n: 512, dt: 2.5e-4 }), levels);
    for (const level of levels) {
      const a = coarse.crossing(level);
      const b = fine.crossing(level);
      console.info(
        `nls-2d A = 3.0: max|u| ≥ ${level} の時刻 ${a.toFixed(6)} / ${b.toFixed(6)}、縮めた形と R の差 ${coarse.shapeAt.get(level)!.toFixed(4)} / ${fine.shapeAt.get(level)!.toFixed(4)}`,
      );
      expect(Math.abs(a - b)).toBeLessThan(1e-4);
      expect(Math.abs(coarse.shapeAt.get(level)! - fine.shapeAt.get(level)!)).toBeLessThan(5e-3);
    }
    // virial: 時間刻みを半分にするとずれは 1/4 近くに減る（打ち切りまでの最大）
    console.info(`nls-2d A = 3.0: virial のずれ ${coarse.virial.toExponential(2)} / ${fine.virial.toExponential(2)}`);
    expect(fine.virial).toBeLessThan(coarse.virial / 3);
    for (const r of [coarse, fine]) {
      const d = levels.map((l) => r.shapeAt.get(l)!);
      expect(d[1]!).toBeLessThan(d[0]!);
      expect(d[2]!).toBeLessThan(d[1]!);
    }
  });
});
