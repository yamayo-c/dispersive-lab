import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "その場で広がる",
    params: { k0: 0 },
    note: "k₀ = 0 では波束は進まず、中心が初めの位置のまま左右対称に広がる。",
  },
  {
    label: "細く始める",
    params: { s: 0.5 },
    note: "初めの幅を半分（s = 0.5）にすると、t = 4 の幅は s = 1 のときのおよそ 2 倍になる。細いほど速く広がる。",
  },
]);
