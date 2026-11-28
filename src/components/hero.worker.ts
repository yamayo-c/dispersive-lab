/// <reference lib="webworker" />
import { heroSetup, runHero } from "../hero/run";
import { spacetimeNorm } from "../viz/spacetime";

/**
 * トップの図「広がる／まとまる」の計算。振幅 A を受け取り、src/hero/run.ts の runHero で T_END まで回して、
 * 時空図の RGBA と、行ごとの時刻・max|u| を返す（計算は検証テストと同じ関数）。
 */
declare const self: DedicatedWorkerGlobalScope;

export interface HeroRequest {
  id: number;
  A: number;
  width: number;
  height: number;
  xRange: readonly [number, number];
}

export interface HeroResponse {
  id: number;
  A: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray<ArrayBuffer>;
  t: Float64Array<ArrayBuffer>;
  supNorm: Float64Array<ArrayBuffer>;
}

self.onmessage = (ev: MessageEvent<HeroRequest>) => {
  const { id, A, width, height, xRange } = ev.data;
  const run = runHero(heroSetup(A), height, { width, xRange });
  const st = run.spacetime!;
  const rgba = new Uint8ClampedArray(width * height * 4);
  st.paint(rgba, spacetimeNorm(st), 0, height - 1, 4, "magnitude");
  const msg: HeroResponse = { id, A, width, height, rgba, t: run.t as Float64Array<ArrayBuffer>, supNorm: run.supNorm as Float64Array<ArrayBuffer> };
  self.postMessage(msg, [rgba.buffer, msg.t.buffer, msg.supNorm.buffer]);
};
