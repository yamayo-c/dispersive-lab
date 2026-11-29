import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "波数を半分に",
    params: { k: 1 },
    note: "Schrödinger では ω/k = k なので、波数を 2 から 1 に下げると山の速さも 2 から 1 に半分になる。",
  },
  {
    label: "分散のない波",
    params: { eq: 3 },
    note: "移流 u_t + u_x = 0 では ω = k。どの波数でも山は同じ速さ 1 で進む（k を動かしても変わらない）。",
  },
  {
    label: "Klein–Gordon",
    params: { eq: 2 },
    note: "ω/k = √(1 + k²)/k はいつも 1 より大きい（k = 2 で 1.12）。k を小さくするほど山は速くなる。",
  },
]);
