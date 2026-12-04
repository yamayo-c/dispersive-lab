import { defineSim } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";
import { vortexInitial, vortexProfile, type Vortex } from "./vortex";

/**
 * 2 次元の立方 defocusing NLS（Gross–Pitaevskii 方程式の外場のない場合）
 *
 *     i u_t + Δu − |u|² u = 0   （α = 1, κ = −1）
 *
 * を周期の正方形 [−L/2, L/2)² で解く（src/solvers/nls2d.ts）。背景は |u| = 1（一様な解は u = e^{−it}）。
 * 巻き数 +1 の渦を (x₀, y_c + d/2)、−1 の渦を (x₀, y_c − d/2) に置く。点渦の理論では、対は間隔 d を保って +x の向きに
 * 速さ 2/d で進む（周期の箱では ϑ 関数の補正つき。vortex.ts の pairSpeedTorus）。
 * 画面には平面の図と、対の進む向きの直線 y = 0（2 つの渦のあいだ）の上の断面 u(x, 0, t) を出す。
 */
export const ALPHA = 1;
export const KAPPA = -1;
export const LENGTH = 128;
export const N = 256;
export const DT = 0.02;
export const T_END = 60;
/** 対の中心の最初の位置。格子点（刻み 0.5）と格子線から外す（巻き数の数え方があいまいにならないように） */
export const X0 = -20.13;
export const Y_CENTER = 0.13;

/** 渦の振幅 f（f'' + f'/r − f/r² + f(1 − f²) = 0） */
export const PROFILE = vortexProfile();

/** 間隔 d の渦（+1 が上）と反渦（−1 が下） */
export function pairVortices(d: number): Vortex[] {
  return [
    { x: X0, y: Y_CENTER + d / 2, s: 1 },
    { x: X0, y: Y_CENTER - d / 2, s: -1 },
  ];
}

export default defineSim({
  params: [
    {
      key: "d",
      label: "渦の間隔 d₀",
      min: 3,
      max: 16,
      step: 0.5,
      default: 8,
      description: "巻き数 +1 と −1 の渦を縦に並べる間隔。点渦の理論では対は速さ 2/d で右へ進む。3 まで縮めると渦が消える",
      format: (v) => `${v.toFixed(1)}（点渦の理論の速さ 2/d₀ = ${(2 / v).toFixed(3)}）`,
    },
  ],
  setup(p) {
    const d = p.d ?? 8;
    return {
      kind: "nls2d" as const,
      grid: makeGrid(N, LENGTH),
      equation: { alpha: ALPHA, kappa: KAPPA },
      dt: DT,
      stepsPerFrame: 5,
      tEnd: T_END,
      xRange: [-36, 36] as const,
      yRange: [-1.25, 1.25] as const,
      initial: vortexInitial(PROFILE, pairVortices(d), LENGTH),
    };
  },
});
