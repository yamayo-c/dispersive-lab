/// <reference lib="webworker" />
import { readingNorm, readingRuns } from "./readingRun";

/**
 * 「時空図の読み方」の本文の図の計算（readingRun.ts）。3 つの組の時空図を RGBA に塗り、
 * 波形を描くための |u| の値（列 × 行。行は上 = t の終わりから）と、行ごとの時刻を返す。
 */
declare const self: DedicatedWorkerGlobalScope;

export interface ReadingPanelData {
  label: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** |u|（行 y・列 c が y * width + c） */
  magnitude: Float32Array<ArrayBuffer>;
  /** 行 y の時刻 */
  t: Float64Array<ArrayBuffer>;
  xRange: readonly [number, number];
  /** 明るさの基準（波形の縦軸もこれに合わせる） */
  norm: number;
  yMax: number;
}

self.onmessage = () => {
  const panels: ReadingPanelData[] = readingRuns().map(({ label, setup, spacetime: st }) => {
    const norm = readingNorm(setup);
    const rgba = new Uint8ClampedArray(st.width * st.height * 4);
    st.paint(rgba, norm, 0, st.height - 1, 4, "magnitude");
    const magnitude = new Float32Array(st.width * st.height);
    for (let k = 0; k < magnitude.length; k++) magnitude[k] = st.values[2 * k]!;
    const t = new Float64Array(st.height);
    for (let y = 0; y < st.height; y++) t[y] = st.timeOf(y);
    return { label, width: st.width, height: st.height, rgba, magnitude, t, xRange: setup.xRange!, norm, yMax: setup.yRange![1] };
  });
  self.postMessage(
    panels,
    panels.flatMap((p) => [p.rgba.buffer, p.magnitude.buffer, p.t.buffer]),
  );
};
