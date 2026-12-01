import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "低い山 A = 1",
    params: { A: 1 },
    note: "s ≈ 0.62 なのでソリトンは 1 つだけ（予言の高さ 0.76）。残りは左へ流れる放射になり、u が負になるところ（最小 −0.1 ほど）が見える。",
  },
  {
    label: "放射なし A = 6",
    params: { A: 6 },
    note: "s = 2 なので放射が出ず、高さ 8 と 2 の 2 つのソリトンだけに分かれる。破線は 2 ソリトンの厳密解。",
  },
  {
    label: "放射なし A = 12",
    params: { A: 12 },
    note: "s = 3 なので、高さ 18・8・2 の 3 つのソリトンだけに分かれ、放射は出ない。",
  },
]);
