import type { Marker, ParamValues } from "../lib/simulation";

/** メインスレッド → Worker */
export type WorkerRequest =
  /** 定義を読み込み、パラメータで初期化して t = 0 に戻す */
  | { type: "init"; slug: string; params: ParamValues; requestId: number }
  /** stepsPerFrame ステップ進めて 1 コマ返す */
  | { type: "advance"; requestId: number };

/** requestId を除いた要求（メインスレッド側で requestId を付けて送る） */
export type WorkerRequestBody = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, "requestId"> : never) : never;

/** Worker → メインスレッド */
export type WorkerResponse =
  | {
      type: "ready";
      requestId: number;
      x: Float64Array;
      tEnd: number;
      dt: number;
      n: number;
      yRange: readonly [number, number];
      /** 横軸の表示範囲（省略時は区間全体） */
      xRange?: readonly [number, number];
      hasExact: boolean;
      /** 破線で重ねるのが厳密解でなく比較の解（線形の解など）のときの、名前と CSV の列の名前（src/lib/simulation.ts の referenceInfo） */
      reference?: { label: string; column: string };
      /** 実数値の方程式（KdV など）と、Re u を実数の場として描く設定なら true。その場そのものを描き、Re/Im/|u| の切り替えを出さない */
      real: boolean;
      /** 実数の場として描くときの名前（"u" か "Re u"） */
      fieldLabel: string;
      /** 横軸の名前（ほとんどは "x"。FPUT 格子では格子の番号 "j" かモードの番号 "k"） */
      xLabel: string;
      /** CSV に書き出すときの、実数の場の列の名前 */
      fieldColumn: string;
      /** 実数の場の明るさを |u| にする（正負の両方の値をとる場。src/viz/runSpacetime.ts の absBrightness） */
      absBrightness: boolean;
      /** 線グラフに最初から Re u も描く */
      showRe: boolean;
      frame: Frame;
    }
  | { type: "frame"; requestId: number; frame: Frame }
  | { type: "error"; requestId: number; message: string };

export interface Frame {
  t: number;
  re: Float64Array;
  im: Float64Array;
  exactRe?: Float64Array;
  exactIm?: Float64Array;
  /** 画面に出す数値（保存量の相対変化など）。値は表示用に整形した文字列 */
  stats: readonly { label: string; value: string }[];
  /** グラフに重ねる縦線の印 */
  markers?: readonly Marker[];
  /** tEnd に達したか */
  done: boolean;
  /** 2 次元の計算（nls2d）の平面の場（任意。PlanePlot.tsx が描く） */
  plane?: Plane;
}

/**
 * 2 次元の場を表示用に間引いたもの（正方形）。標本の座標は x_k = y_k = lo + k·step（k = 0, …, m − 1）、
 * 配列は行ごと（添字 ky·m + kx。ky が増えると y が増える）。
 */
export interface Plane {
  m: number;
  lo: number;
  step: number;
  re: Float32Array;
  im: Float32Array;
}
