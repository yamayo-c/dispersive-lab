import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "分散を強く",
    params: { delta: 0.03 },
    note: "δ = 0.03 では、t = 3.6 t_B に並ぶ山（高さ 0.3 を超えるもの。本文と同じ数え方）が 6 個に減る（既定の δ = 0.022 では 8 個）。",
  },
  {
    label: "分散を弱く",
    params: { delta: 0.015 },
    note: "δ = 0.015 では、t = 3.6 t_B の山が 12 個に増える。",
  },
]);
