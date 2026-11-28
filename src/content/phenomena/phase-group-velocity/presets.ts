import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "ゆっくり",
    params: { k0: 1 },
    note: "k₀ = 1 では山の印が速さ 1、包絡線の印が速さ 2 で進み、t = 6 で包絡線の頂点は山の印より 6 前に出る。",
  },
  {
    label: "細い包絡線",
    params: { s: 4 },
    note: "包絡線を細くすると速く広がり、山の並びが少しずつ変わる。山の印と実際の山は t = 6 までに 1/8 周期以上ずれる。",
  },
]);
