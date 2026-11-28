import { defineSim } from "../lib/simulation";
import { makeGrid } from "../solvers/grid";

/**
 * トップのヒーロー「広がる／まとまる」の計算（案）。
 *
 * focusing 立方 NLS  i u_t + u_xx + 2|u|²u = 0（α = 1, κ = 2。nls-soliton などと同じ規約）に、
 * Gauss 型の初期値 u₀(x) = A e^{−x²/2} を置き、振幅 A だけを動かす。
 * 振幅が小さいと非線形の項は効かず、線形 Schrödinger と同じく広がって高さが t^{−1/2} の割合で下がる。
 * 振幅が大きいと、山が高さを保ったまま残る。画面に出す主張は src/hero/verify.test.ts が確かめる。
 *
 * 周期 L = 128 の区間で計算する。線形の場合の |u| の幅は (1 + 4t²)^{1/2} で、t = T_END = 16 で約 32 なので、
 * 区間の端 ±64 での |u| は中心の e^{−2} 倍程度より小さい（隣の周期からの寄与は検証の傾きに効かない大きさ。テストで確かめる）。
 * この src/hero は src/lib・src/solvers の外なので、事前計算のハッシュ（scripts/precompute.ts）には入らない。
 */
export const ALPHA = 1;
export const KAPPA = 2;
export const LENGTH = 128;
export const N = 1024;
export const DT = 0.005;
export const T_END = 16;

/** 振幅の範囲 */
export const A_MIN = 0.2;
export const A_MAX = 2;
export const A_DEFAULT = 1.6;

/**
 * 画面の文の主張に使う数値。どれも src/hero/verify.test.ts が確かめる。
 * - A ≤ SPREAD_MAX: 時刻 SLOPE_WINDOW の間の max|u| の log-log の傾きが −1/2 に近い（広がる）
 * - A ≥ KEEP_MIN: max|u| が下がらず、質量のほとんどが中心の近く（|x| < CORE）に残る（まとまる）
 * その間の振幅については何も主張しない。
 */
export const SPREAD_MAX = 0.4;
export const KEEP_MIN = 1.2;
export const SLOPE_WINDOW = [4, 16] as const;
export const CORE = 6;

export default defineSim({
  params: [
    {
      key: "A",
      label: "振幅 A",
      min: A_MIN,
      max: A_MAX,
      step: 0.1,
      default: A_DEFAULT,
      description: "初期値 A e^{−x²/2} の高さ",
    },
  ],
  setup(values) {
    const A = values.A ?? A_DEFAULT;
    return {
      kind: "schrodinger",
      grid: makeGrid(N, LENGTH),
      equation: { alpha: ALPHA, kappa: KAPPA },
      dt: DT,
      stepsPerFrame: 20,
      tEnd: T_END,
      initial: (x) => [A * Math.exp((-x * x) / 2), 0],
      xRange: [-24, 24],
    };
  },
});
