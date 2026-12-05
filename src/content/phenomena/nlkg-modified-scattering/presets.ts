import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "強まる側 λ = −1",
    params: { eps: 0.7, lambda: -1, view: 1 },
    note: "λ = −1 では、実線の振動が破線（線形の解）より進んでいき、x = 0 の位相は t = 400 で約 1.1 rad 進む（既定の λ = +1 では約 1.2 rad 遅れる）。",
  },
  {
    label: "振幅を半分に",
    params: { eps: 0.35, lambda: 1, view: 1 },
    note: "ε = 0.35 では t = 400 の位相の遅れが約 0.30 rad で、ε = 0.7 のときの約 1/4。ずれの速さは振幅の 2 乗に比例する。",
  },
  {
    label: "u のまま見る",
    params: { eps: 0.7, lambda: 1, view: 0 },
    note: "縦軸を u に戻すと、波は t^{−1/2} で低くなる。x = 0 の振れ幅は t = 100 で約 0.072、t = 400 で約 0.036（4 倍の時刻で半分）。",
  },
]);
