import { linearGaussian, nlsSoliton, periodize, type GaussianPacket, type Soliton } from "../../../lib/exact";
import { defineSim } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * 時空図の読み方。同じ高さ 1・幅およそ 1 の山から始めて、
 *
 * - wave = 0「形を保つ山」: focusing 立方 NLS  i u_t + u_xx + 2|u|²u = 0（α = 1, κ = 2）の 1 ソリトン a = 1
 *       u = sech(x − vt) exp(i(vx/2 + (1 − v²/4)t))
 * - wave = 1「広がる波束」: 線形 Schrödinger  i u_t + u_xx = 0（α = 1, κ = 0）の Gauss 波束 s = 1, k₀ = v/2
 *       （中心は群速度 2k₀ = v で進む。|u| の幅は (1 + 4t²)^{1/2}）
 *
 * を同じ周期区間 L = 32π で計算する。どちらも中心は速さ v で進む。
 * 搬送波 e^{ivx/2} が周期 L で周期的になるには vL/2 = 16πv ∈ 2πℤ、つまり 8v ∈ ℤ が要る。速さのスライダーは 0.25 刻み
 * （URL のクエリで与えた値も clampParam が 0.25 の格子に丸める）なので必ず満たす。
 */
export const ALPHA = 1;
export const KAPPA = 2;
export const LENGTH = 32 * Math.PI;
export const CENTER = 0;
export const T_END = 8;
/** 表示する横軸の範囲（計算は区間全体 [−16π, 16π)） */
export const X_RANGE = [-30, 30] as const;

/** 選択肢 wave の番号 */
export const KEEP = 0;
export const SPREAD = 1;
export const WAVE_NAMES = ["形を保つ山", "広がる波束"] as const;

export function soliton(velocity: number): Soliton {
  return { amplitude: 1, velocity, center: CENTER, phase: 0 };
}

export function packet(velocity: number): GaussianPacket {
  return { amplitude: 1, width: 1, center: CENTER, wavenumber: velocity / 2 };
}

/** y を区間 [−L/2, L/2) に折り返す */
function wrap(y: number): number {
  return y - LENGTH * Math.floor((y + LENGTH / 2) / LENGTH);
}

/**
 * 周期区間での 1 ソリトン。包絡線は中心 x₀ + vt から最も近い像だけで評価する
 * （区間の半分の距離での裾は 2e^{−16π} ≈ 3e-22 なので、ほかの像は丸め誤差より小さい）。
 * 8v ∈ ℤ なら位相 vx/2 は周期 L で周期的なので、中心の近くへ折り返した点で評価しても同じ値になる。
 */
export function periodicSoliton(v: number, x: number, t: number): [number, number] {
  const c = CENTER + v * t;
  return nlsSoliton(soliton(v), ALPHA, KAPPA, c + wrap(x - c), t);
}

/** 周期区間での Gauss 波束（線形なので、実数直線上の厳密解を周期化したものが厳密解） */
export function periodicPacket(v: number, x: number, t: number): [number, number] {
  const p = packet(v);
  return periodize((y, tt) => linearGaussian(p, ALPHA, y, tt), LENGTH, x, t);
}

export default defineSim({
  params: [
    {
      key: "wave",
      label: "波",
      min: 0,
      max: 1,
      step: 1,
      default: KEEP,
      description: "形を保つ山（非線形 Schrödinger のソリトン）と、広がる波束（線形 Schrödinger）",
      format: (v) => WAVE_NAMES[v === SPREAD ? SPREAD : KEEP],
    },
    {
      key: "v",
      label: "速さ v",
      min: -1.5,
      max: 1.5,
      step: 0.25,
      default: 1,
      description: "山の中心が進む速さ。時空図では線の傾きになる",
    },
  ],
  setup(p) {
    const v = p.v ?? 1;
    const spread = p.wave === SPREAD;
    const exact = spread ? (x: number, t: number) => periodicPacket(v, x, t) : (x: number, t: number) => periodicSoliton(v, x, t);
    return {
      kind: "schrodinger",
      grid: makeGrid(1024, LENGTH),
      equation: { alpha: ALPHA, kappa: spread ? 0 : KAPPA },
      dt: 0.005,
      stepsPerFrame: 4,
      tEnd: T_END,
      initial: (x) => exact(x, 0),
      exact,
      yRange: [-1.15, 1.15],
      xRange: X_RANGE,
    };
  },
});
