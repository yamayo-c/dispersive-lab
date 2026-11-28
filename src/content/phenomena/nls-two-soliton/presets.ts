import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "同位相で正面衝突",
    params: { a1: 1, a2: 1, v1: 1, v2: -1, phi: 0 },
    note: "高さ 1 の 2 つを、同じ速さで向かい合わせ、同位相でぶつける。衝突の瞬間に高さがおよそ 2（= 1 + 1）まで上がる。",
  },
  {
    label: "逆位相で正面衝突",
    params: { a1: 1, a2: 1, v1: 1, v2: -1, phi: 1 },
    note: "同じ 2 つを逆位相（φ = π）でぶつけると、山は重ならず、衝突中の高さは 1.3 未満にとどまる。",
  },
]);
