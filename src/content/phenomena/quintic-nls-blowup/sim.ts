import { variance } from "../../../lib/conserved";
import { defineSim, type SimCheck } from "../../../lib/simulation";
import { makeGrid, type Grid1D } from "../../../solvers/grid";

/**
 * 1 次元の 5 次 focusing NLS（L² 臨界）
 *
 *     i u_t + u_xx + |u|⁴ u = 0   （α = 1, κ = 1, σ = 2）
 *
 * を周期 L = 40 の区間 [−20, 20) で解く。
 *
 * 保存量: 質量 M = ∫|u|²、エネルギー H = ∫ ( |u_x|² − ⅓|u|⁶ )（src/lib/conserved.ts の schrodingerEnergy）。
 * virial 恒等式: V(t) = ∫x²|u|² は V'' = 8H を満たす。
 */
export const ALPHA = 1;
export const KAPPA = 1;
export const SIGMA = 2;
export const LENGTH = 40;
export const N = 2048;
export const DT = 2e-5;
/** max|u| がこれを超えたら計算を止める（N = 2048 で集中を解ける範囲。N = 8192 と超える時刻が揃う） */
export const STOP_AT = 6;

/** 基準のガウス型の初期値 A e^{−x²} を流す時間 */
export const T_GAUSS = 0.4;
/** 厳密な爆発解の爆発時刻 T と、見せる区間の終わり（0.9T） */
export const T_BLOWUP = 1;
export const T_EXACT_END = 0.9;

/** 基底状態 Q(x) = (3 sech² 2x)^{1/4}。Q'' − Q + Q⁵ = 0 の正の偶関数解 */
export function groundState(x: number): number {
  return Math.pow(3, 0.25) / Math.sqrt(Math.cosh(2 * x));
}

/** M[Q] = ∫ Q² = √3 π / 2 */
export const MASS_Q = (Math.sqrt(3) * Math.PI) / 2;

/** A e^{−x²} の質量 M = A² √(π/2) */
export function gaussianMass(a: number): number {
  return a * a * Math.sqrt(Math.PI / 2);
}

/** A e^{−x²} のエネルギー H = A² √(π/2) − (A⁶/3) √(π/6) */
export function gaussianEnergy(a: number): number {
  return a * a * Math.sqrt(Math.PI / 2) - (Math.pow(a, 6) / 3) * Math.sqrt(Math.PI / 6);
}

/** A e^{−x²} の分散 V(0) = ∫ x² A² e^{−2x²} = A² √(π/2) / 4 */
export function gaussianVariance(a: number): number {
  return (a * a * Math.sqrt(Math.PI / 2)) / 4;
}

/** ∫ y² Q(y)² dy = √3 ∫ y² sech 2y dy = √3 π³ / 32 */
export const MOMENT_Q = (Math.sqrt(3) * Math.pow(Math.PI, 3)) / 32;

/**
 * virial 恒等式 V'' = 8H から決まる放物線 V(0) + V'(0) t + 4H t² の係数。
 * - ガウス型（実数の初期値）: V'(0) = 0。
 * - 厳密な爆発解: V(t) = (T − t)² ∫y²Q² がちょうど放物線で、V(0) = T²I、V'(0) = −2TI、H = I/4（I = ∫y²Q²）。
 */
export function virialParabola(mode: number, a: number): { v0: number; v1: number; h: number } {
  if (mode === 1) return { v0: T_BLOWUP * T_BLOWUP * MOMENT_Q, v1: -2 * T_BLOWUP * MOMENT_Q, h: MOMENT_Q / 4 };
  return { v0: gaussianVariance(a), v1: 0, h: gaussianEnergy(a) };
}

/** virial 恒等式とのずれ |V(t) − (V(0) + V'(0)t + 4Ht²)| / V(0)（格子 grid の上で V を計算する） */
export function virialCheck(grid: Grid1D, mode: number, a: number): SimCheck {
  const { v0, v1, h } = virialParabola(mode, a);
  return {
    label: "virial 恒等式とのずれ（V(0) で割る）",
    compute: (u, t) => (variance(grid, u) - (v0 + v1 * t + 4 * h * t * t)) / v0,
  };
}

/** M = M[Q] になる振幅 A = (3π/2)^{1/4} ≈ 1.4734 */
export const A_MASS = Math.pow((3 * Math.PI) / 2, 0.25);
/** H = 0 になる振幅 A = (3√3)^{1/4} ≈ 1.5098 */
export const A_ENERGY = Math.pow(3 * Math.sqrt(3), 0.25);

/**
 * 擬等角変換で基底状態から作る厳密な爆発解（時刻 T で爆発する）
 *
 *     u(x, t) = (T − t)^{−1/2} Q(x/(T − t)) exp(i[1/(T − t) − x²/(4(T − t))]).
 *
 * 質量はちょうど M[Q]。周期区間の端 |x| = 20 で振幅は 1e-8 未満（t ≤ 0.9）なので、位相 −x²/4(T − t) が周期的でないことは効かない。
 */
export function blowupSolution(x: number, t: number, T = T_BLOWUP): [number, number] {
  const s = T - t;
  const amp = groundState(x / s) / Math.sqrt(s);
  const phase = 1 / s - (x * x) / (4 * s);
  return [amp * Math.cos(phase), amp * Math.sin(phase)];
}

function describeAmplitude(a: number): string {
  const m = gaussianMass(a) / MASS_Q;
  const h = gaussianEnergy(a);
  const region = m < 1 ? "M < M[Q]" : h < 0 ? "H < 0" : "M ≥ M[Q], H ≥ 0";
  return `${a.toFixed(2)}（M/M[Q] = ${m.toFixed(2)}、H = ${h.toFixed(2)}、${region}）`;
}

export default defineSim({
  params: [
    {
      key: "mode",
      label: "初期値",
      min: 0,
      max: 1,
      step: 1,
      default: 0,
      description: "ガウス型 A exp(−x²) か、t = 1 で爆発する厳密解（擬等角変換）か",
      format: (v) => (v === 1 ? "厳密な爆発解" : "ガウス型 A exp(−x²)"),
    },
    {
      key: "a",
      label: "振幅 A",
      min: 1,
      max: 2.2,
      step: 0.02,
      default: 1.6,
      description: "ガウス型のときだけ効く。M < M[Q]（A < 1.473）なら爆発しない。H < 0（A > 1.510）なら有限時間で爆発する",
      format: describeAmplitude,
    },
  ],
  setup(p) {
    const exactMode = (p.mode ?? 0) === 1;
    const a = p.a ?? 1.6;
    const grid = makeGrid(N, LENGTH);
    const base = {
      kind: "schrodinger" as const,
      grid,
      equation: { alpha: ALPHA, kappa: KAPPA, sigma: SIGMA },
      dt: DT,
      stepsPerFrame: 25,
      stopAt: STOP_AT,
      xRange: [-6, 6] as const,
      yRange: [-STOP_AT, STOP_AT] as const,
      checks: [virialCheck(grid, exactMode ? 1 : 0, a)],
    };
    if (exactMode) {
      return {
        ...base,
        tEnd: T_EXACT_END,
        initial: (x: number) => blowupSolution(x, 0),
        exact: (x: number, t: number) => blowupSolution(x, t),
      };
    }
    return {
      ...base,
      tEnd: T_GAUSS,
      initial: (x: number) => [a * Math.exp(-x * x), 0] as const,
    };
  },
});
