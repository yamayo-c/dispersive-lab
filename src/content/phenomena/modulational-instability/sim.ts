import { defineSim } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * focusing 立方 NLS  i u_t + (1/2) u_xx + |u|²u = 0（α = 1/2, κ = 1。光ファイバーの規格化）の
 * 平面波 e^{it} の変調不安定性と、その非線形の帰結である Akhmediev ブリーザー。
 *
 * Akhmediev ブリーザー（0 < a < 1/2, Ω = 2√(1−2a), b = √(8a(1−2a))）:
 *
 *     u(x, t) = [(1−4a) cosh(bt) + √(2a) cos(Ωx) + i b sinh(bt)] / [√(2a) cos(Ωx) − cosh(bt)] · e^{it}.
 *
 * x について周期 2π/Ω、t → ±∞ で |u| → 1（平面波）、t = 0, x = 0 で最大 |u| = 1 + 2√(2a)。
 * 分母は √(2a) − 1 < 0 以下なので、すべての (x, t) で滑らか。
 *
 * solver は t = 0 から始まるので、ページの時刻 s ∈ [0, 2T] をブリーザーの時刻 t = s − T に対応させる
 * （ピークは s = T）。区間は 1 周期 L = 2π/Ω。
 */
export const ALPHA = 0.5;
export const KAPPA = 1;
/** ブリーザーの時刻 t ∈ [−T, T] を計算する */
export const HALF_SPAN = 6;
export const N = 256;
export const DT = 0.001;

/** ブリーザーの変調の波数 Ω = 2√(1−2a) */
export function breatherWavenumber(a: number): number {
  return 2 * Math.sqrt(1 - 2 * a);
}

/** ブリーザーの成長率 b = √(8a(1−2a)) */
export function breatherGrowth(a: number): number {
  return Math.sqrt(8 * a * (1 - 2 * a));
}

/** 線形化した変調不安定性の成長率 σ(K) = K√(1 − K²/4)（0 < K < 2、それ以外は 0） */
export function growthRate(K: number): number {
  return K > 0 && K < 2 ? K * Math.sqrt(1 - (K * K) / 4) : 0;
}

/** Akhmediev ブリーザー u(x, t)（ピークが t = 0） */
export function akhmediev(a: number, x: number, t: number): [number, number] {
  const omega = breatherWavenumber(a);
  const b = breatherGrowth(a);
  const s = Math.sqrt(2 * a);
  const ch = Math.cosh(b * t);
  const c = s * Math.cos(omega * x);
  const d = c - ch;
  const nr = ((1 - 4 * a) * ch + c) / d;
  const ni = (b * Math.sinh(b * t)) / d;
  const cr = Math.cos(t);
  const ci = Math.sin(t);
  return [nr * cr - ni * ci, nr * ci + ni * cr];
}

/** Peregrine 解 u = (1 − 4(1 + 2it)/(1 + 4x² + 4t²)) e^{it}（a → 1/2 の極限。最大 |u| = 3） */
export function peregrine(x: number, t: number): [number, number] {
  const d = 1 + 4 * x * x + 4 * t * t;
  const nr = 1 - 4 / d;
  const ni = (-8 * t) / d;
  const cr = Math.cos(t);
  const ci = Math.sin(t);
  return [nr * cr - ni * ci, nr * ci + ni * cr];
}

export default defineSim({
  params: [
    {
      key: "a",
      label: "a",
      min: 0.05,
      max: 0.45,
      step: 0.05,
      default: 0.25,
      description: "1/2 に近いほど周期 2π/Ω が伸び、ピーク 1 + 2√(2a) が高くなる（極限は Peregrine 解の 3）",
    },
  ],
  setup(p) {
    const a = p.a ?? 0.25;
    const length = (2 * Math.PI) / breatherWavenumber(a);
    const exact = (x: number, s: number) => akhmediev(a, x, s - HALF_SPAN);
    return {
      kind: "schrodinger",
      grid: makeGrid(N, length),
      equation: { alpha: ALPHA, kappa: KAPPA },
      dt: DT,
      stepsPerFrame: 20,
      tEnd: 2 * HALF_SPAN,
      initial: (x) => exact(x, 0),
      exact,
      yRange: [-3.2, 3.2],
    };
  },
});
