import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "止まったソリトン",
    params: { a: 1, v: 0 },
    note: "速度 0 のソリトンはその場にとどまり、t = 40 まで高さ 1 のまま形を変えない。",
  },
  {
    label: "高く細いソリトン",
    params: { a: 2, v: 0 },
    note: "高さを 2 倍（a = 2）にすると、幅（|u| の半値幅）は半分になる。これも形を変えずにとどまる。",
  },
]);
