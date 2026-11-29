import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "ゆっくりすれ違う",
    params: { type: 0, v: 0.2 },
    note: "v = 0.2 では、すれ違ったあとに点線より 3.15 前に出る（v = 0.5 の 1.20 の 2.6 倍）。",
  },
  {
    label: "キンクどうし",
    params: { type: 1, v: 0.5 },
    note: "同じ向きのキンクどうしは x = ±1.25 まで近づいて押し返し合い、そこから離れていく。",
  },
  {
    label: "高いブリーザー",
    params: { type: 2, omega: 0.2 },
    note: "ω = 0.2 では中心の高さが 5.48 まで上がり、キンクと反キンクの組のように開くが、離れずに周期 31.4 で閉じては開く。",
  },
]);
