import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "高さの差が大きい",
    params: { k1: 2, k2: 0.5 },
    note: "高いソリトン（高さ 2）が低いソリトン（高さ 0.125）を追い越す瞬間 t = 0 には、山が 1 つに融け合う。",
  },
  {
    label: "高さが近い",
    params: { k1: 1.2, k2: 1 },
    note: "高さの近い 2 つ（0.72 と 0.5）では、追い越しの瞬間 t = 0 にも山は 2 つのまま。",
  },
]);
