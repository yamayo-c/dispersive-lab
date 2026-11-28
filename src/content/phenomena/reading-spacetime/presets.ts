import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "止まった山",
    params: { wave: 0, v: 0 },
    note: "その場にとどまる山は、時空図では縦にまっすぐな線になる。t = 8 まで高さ 1 のまま形を変えない。",
  },
  {
    label: "動く山",
    params: { wave: 0, v: 1 },
    note: "速さ 1 で進む山は斜めの線になる。t = 8 には x = 8 まで進んでいて、線の傾きが速さを表す。",
  },
  {
    label: "広がる波束",
    params: { wave: 1, v: 0 },
    note: "広がる波束は上へ開く扇形になる。t = 4 から t = 8 で幅がおよそ 2 倍になり、高さは t = 8 で初めの 1/4 ほどに下がる。",
  },
]);
