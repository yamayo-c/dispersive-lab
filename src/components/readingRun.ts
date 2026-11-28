import { defaultParams, type SchrodingerSetup } from "../lib/simulation";
import { presetValues } from "../site/presets";
import presets from "../content/phenomena/reading-spacetime/presets";
import sim from "../content/phenomena/reading-spacetime/sim";
import { runSpacetime } from "../viz/runSpacetime";

/**
 * 「時空図の読み方」の本文の図（SpacetimeReading.tsx）の計算。ページの「やってみる」の 3 つの組（presets.ts）を、
 * ページと同じ setup のまま runSpacetime で最後まで回して、時空図のラスタにする。
 * ブラウザ（reading.worker.ts）と検証テスト（verify.test.ts）が同じこの関数と大きさを使う。
 *
 * 列の間隔は 60 / 600 = 0.1（高さ 1 の山の頂上を列で測っても 2 桁で 1.00 と出る）。
 * 行の数 READING_ROWS − 1 = 200 は全ステップ数 1600 の約数なので、各行はちょうど 8 ステップごとの解
 * （行の時刻 = solver の時刻。補間した時刻ではない）。
 */
export const READING_COLS = 600;
export const READING_ROWS = 201;

/** ベンチの帯と同じ明るさの基準（Simulation.tsx の stripNorm: 縦軸の上端の 0.85 倍） */
export function readingNorm(setup: SchrodingerSetup): number {
  return Math.abs(setup.yRange![1]) * 0.85;
}

export function readingRuns() {
  const defaults = defaultParams(sim);
  return presets.map((p) => {
    const setup = sim.setup(presetValues(p, defaults)) as SchrodingerSetup;
    return { label: p.label, setup, spacetime: runSpacetime(setup, READING_COLS, READING_ROWS) };
  });
}
