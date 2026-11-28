import { defineSim, type Marker } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * 分散関係: 平面波 e^{i(kx − ωt)} を 4 つの線形の方程式で動かし、山の進む速さ ω/k を見比べる。
 *
 * 計算は src/solvers/linear.ts（各 Fourier 係数に e^{−iω(k)t} を掛ける）。周期 L = 4π の区間なので、
 * 平面波の波数は k = m/2（m は整数）に限られる。スライダーの刻み 0.5 はそのため。
 * 画面には実部 Re u = cos(kx − ωt) を描く（|u| = 1 は一定で、山の動きが見えないため）。
 */
export const LENGTH = 4 * Math.PI;

export interface Model {
  /** スライダーの横に出す名前 */
  name: string;
  /** 方程式（Unicode。画面の補足と検証テストの名前に使う） */
  equation: string;
  /** 分散関係 ω(k) */
  omega: (k: number) => number;
}

/** 選べる方程式（パラメータ eq の値が添字） */
export const MODELS: readonly Model[] = [
  { name: "Schrödinger", equation: "i u_t + u_xx = 0", omega: (k) => k * k },
  { name: "Airy", equation: "u_t + u_xxx = 0", omega: (k) => -(k ** 3) },
  { name: "Klein–Gordon", equation: "u_tt − u_xx + u = 0", omega: (k) => Math.sqrt(1 + k * k) },
  { name: "移流（分散なし）", equation: "u_t + u_x = 0", omega: (k) => k },
];

export function model(eq: number): Model {
  const m = MODELS[eq];
  if (!m) throw new Error(`eq は 0〜${MODELS.length - 1}: ${eq}`);
  return m;
}

/** 位相速度 ω/k（山の進む速さ） */
export function phaseVelocity(eq: number, k: number): number {
  return model(eq).omega(k) / k;
}

/** 周期区間 [−L/2, L/2) に戻す */
export function wrap(x: number): number {
  return x - LENGTH * Math.floor((x + LENGTH / 2) / LENGTH);
}

/** 表示用に小数 2 桁（負号は U+2212） */
function fmt(v: number): string {
  return (Math.round(v * 100) / 100).toString().replace("-", "−");
}

export default defineSim({
  params: [
    {
      key: "eq",
      label: "方程式",
      min: 0,
      max: MODELS.length - 1,
      step: 1,
      default: 0,
      description: "平面波を入れる方程式。分散関係 ω(k) が変わる",
      format: (v) => MODELS[v]?.name ?? String(v),
    },
    {
      key: "k",
      label: "波数 k",
      min: 0.5,
      max: 3,
      step: 0.5,
      default: 2,
      description: "山の間隔は 2π/k。山は速さ ω/k で進む",
    },
  ],
  setup(p) {
    const eq = p.eq ?? 0;
    const k = p.k ?? 2;
    const { omega } = model(eq);
    const w = omega(k);
    const c = w / k;
    // 山の印: t = 0 に x = 0 にあった山（kx − ωt = 0）の位置
    const markers = (t: number): Marker[] => [{ x: wrap(c * t), label: `山（ω/k = ${fmt(c)}）` }];
    return {
      kind: "linear",
      grid: makeGrid(512, LENGTH),
      omega,
      dt: 0.01,
      stepsPerFrame: 2,
      tEnd: 6,
      initial: (x) => [Math.cos(k * x), Math.sin(k * x)],
      exact: (x, t) => [Math.cos(k * x - w * t), Math.sin(k * x - w * t)],
      markers,
      yRange: [-1.3, 1.3],
      view: "re",
    };
  },
});
