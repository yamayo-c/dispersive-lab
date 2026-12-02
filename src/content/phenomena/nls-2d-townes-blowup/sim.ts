import { defineSim, type Sim2DCheck } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";
import { townesIntegrals, townesProfile, type CubicNLS2D } from "../../../solvers/nls2d";

/**
 * 2 次元の立方 focusing NLS（L² 臨界）
 *
 *     i u_t + Δu + |u|² u = 0   （α = 1, κ = 1）
 *
 * を周期の正方形 [−L/2, L/2)² で解く（src/solvers/nls2d.ts）。画面には x 軸（y = 0）の上の断面 u(x, 0, t) を出す。
 *
 * 保存量: 質量 M = ∫|u|²、エネルギー H = ∫ ( |∇u|² − ½|u|⁴ )。
 * virial 恒等式: V(t) = ∫|x|²|u|² は V'' = 8∫|∇u|² − 4∫|u|⁴ = 8H を満たす
 * （i u_t + Δu + |u|^{2σ}u = 0 の V'' = 8∫|∇u|² − (4dσ/(σ + 1))∫|u|^{2σ+2} で d = 2、σ = 1）。
 */
export const ALPHA = 1;
export const KAPPA = 1;
/** ガウス型の初期値の格子（周期 L、格子点 N × N）と時間刻み */
export const LENGTH = 20;
/** 厳密な爆発解の格子（位相 e^{−i|x|²/4} の裾を周期区間に収めるため広くする） */
export const LENGTH_EXACT = 30;
export const N = 256;
export const DT = 5e-4;
/** max|u| がこれを超えたら計算を止める（N = 256 で集中を解ける範囲。N = 512 と超える時刻が揃う） */
export const STOP_AT = 8;
/** ガウス型の初期値を流す時間 */
export const T_GAUSS = 1;
/** 厳密な爆発解の爆発時刻 T と、見せる区間の終わり（打ち切りの高さに先に達する） */
export const T_BLOWUP = 1;
export const T_EXACT_END = 0.9;

/** Townes 解 R（ΔR − R + R³ = 0 の正値・球対称・減衰解）の数値表と積分 */
export const TOWNES = townesProfile();
const INTEGRALS = townesIntegrals(TOWNES);
/** M[R] = ∫R² ≈ 11.7009 */
export const MASS_R = INTEGRALS.mass;
/** ∫|y|² R² ≈ 13.8949 */
export const MOMENT_R = INTEGRALS.moment;

/** A e^{−|x|²} の質量 M = πA²/2 */
export function gaussianMass(a: number): number {
  return (Math.PI * a * a) / 2;
}

/** A e^{−|x|²} のエネルギー H = πA² − πA⁴/8 */
export function gaussianEnergy(a: number): number {
  return Math.PI * a * a - (Math.PI * a ** 4) / 8;
}

/** A e^{−|x|²} の分散 V(0) = πA²/4 */
export function gaussianVariance(a: number): number {
  return (Math.PI * a * a) / 4;
}

/** M = M[R] になる振幅 A = √(2M[R]/π) ≈ 2.7293 */
export const A_MASS = Math.sqrt((2 * MASS_R) / Math.PI);
/** H = 0 になる振幅 A = 2√2 ≈ 2.8284 */
export const A_ENERGY = 2 * Math.SQRT2;

/**
 * 擬等角変換で Townes 解から作る厳密な爆発解（時刻 T で爆発する）
 *
 *     u(x, t) = (T − t)^{−1} R(|x|/(T − t)) exp(i[1/(T − t) − |x|²/(4(T − t))]).
 *
 * 質量はちょうど M[R]、エネルギーは H = ¼∫|y|²R² > 0。
 */
export function blowupSolution(x: number, y: number, t: number, T = T_BLOWUP): [number, number] {
  const s = T - t;
  const r2 = x * x + y * y;
  const amp = TOWNES.value(Math.sqrt(r2) / s) / s;
  const phase = 1 / s - r2 / (4 * s);
  return [amp * Math.cos(phase), amp * Math.sin(phase)];
}

/**
 * virial 恒等式 V'' = 8H から決まる放物線 V(0) + V'(0) t + 4H t² の係数。
 * - ガウス型（実数の初期値）: V'(0) = 0。
 * - 厳密な爆発解: V(t) = (T − t)² ∫|y|²R² がちょうど放物線で、V(0) = T²I、V'(0) = −2TI、H = I/4（I = ∫|y|²R²）。
 */
export function virialParabola(mode: number, a: number): { v0: number; v1: number; h: number } {
  if (mode === 1) return { v0: T_BLOWUP * T_BLOWUP * MOMENT_R, v1: -2 * T_BLOWUP * MOMENT_R, h: MOMENT_R / 4 };
  return { v0: gaussianVariance(a), v1: 0, h: gaussianEnergy(a) };
}

/** virial 恒等式とのずれ (V(t) − (V(0) + V'(0)t + 4Ht²)) / V(0) */
export function virialCheck(mode: number, a: number): Sim2DCheck {
  const { v0, v1, h } = virialParabola(mode, a);
  return {
    label: "virial 恒等式とのずれ（V(0) で割る）",
    compute: (s, t) => (s.variance() - (v0 + v1 * t + 4 * h * t * t)) / v0,
  };
}

/**
 * 縮めた形と Townes 解 R の差: ℓ = R(0)/max|u| として、x 軸の上の格子点で |ℓ |u(x, 0)| − R(|x|/ℓ)| の最大（|x|/ℓ ≤ 4）。
 * 中心が原点にある球対称な解で使う（ガウス型も爆発解も原点で最大になる）。
 */
export function townesShapeDifference(s: CubicNLS2D): number {
  const ell = TOWNES.center / s.supNorm();
  const u = s.snapshot();
  const x = s.points();
  let d = 0;
  for (let j = 0; j < x.length; j++) {
    const y = Math.abs(x[j]!) / ell;
    if (y > 4) continue;
    d = Math.max(d, Math.abs(ell * Math.hypot(u.re[j]!, u.im[j]!) - TOWNES.value(y)));
  }
  return d;
}

export const townesShapeCheck: Sim2DCheck = {
  label: "max|u| で縮めた形と R の差",
  compute: (s) => townesShapeDifference(s),
};

function describeAmplitude(a: number): string {
  const m = gaussianMass(a) / MASS_R;
  const h = gaussianEnergy(a);
  const region = m < 1 ? "M < M[R]" : h < 0 ? "H < 0" : "M > M[R], H > 0";
  return `${a.toFixed(2)}（M/M[R] = ${m.toFixed(3)}、H = ${h.toFixed(2)}、${region}）`;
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
      description: "ガウス型 A exp(−|x|²) か、t = 1 で爆発する厳密解（擬等角変換）か",
      format: (v) => (v === 1 ? "厳密な爆発解" : "ガウス型 A exp(−|x|²)"),
    },
    {
      key: "a",
      label: "振幅 A",
      min: 2.5,
      max: 3.2,
      step: 0.05,
      default: 2.8,
      description: "ガウス型のときだけ効く。M < M[R]（A < 2.729）なら爆発しない。H < 0（A > 2.828）なら有限時間で爆発する",
      format: describeAmplitude,
    },
  ],
  setup(p) {
    const exactMode = (p.mode ?? 0) === 1;
    const a = p.a ?? 2.8;
    const base = {
      kind: "nls2d" as const,
      equation: { alpha: ALPHA, kappa: KAPPA },
      dt: DT,
      stepsPerFrame: 2,
      stopAt: STOP_AT,
      xRange: [-5, 5] as const,
      yRange: [-STOP_AT, STOP_AT] as const,
      checks: [virialCheck(exactMode ? 1 : 0, a), townesShapeCheck],
    };
    if (exactMode) {
      return {
        ...base,
        grid: makeGrid(N, LENGTH_EXACT),
        tEnd: T_EXACT_END,
        initial: (x: number, y: number) => blowupSolution(x, y, 0),
        exact: (x: number, y: number, t: number) => blowupSolution(x, y, t),
      };
    }
    return {
      ...base,
      grid: makeGrid(N, LENGTH),
      tEnd: T_GAUSS,
      initial: (x: number, y: number) => [a * Math.exp(-(x * x + y * y)), 0] as const,
    };
  },
});
