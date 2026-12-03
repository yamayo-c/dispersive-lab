import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "線形のばね",
    params: { alpha: 0 },
    note: "α = 0 では第 1 モードの割合が 1 のまま動かない（最後まで 1 とのずれは 1e-12 未満）。",
  },
  {
    label: "振幅を 2 倍に",
    params: { a: 2 },
    note: "A = 2 では戻るのが早まり、t ≈ 6670 で第 1 モードの割合が 0.97 まで戻る。αA が同じ α = 0.5・A = 1 と同じ動きになる。",
  },
  {
    label: "ばねを弱く",
    params: { alpha: 0.125 },
    note: "α = 0.125 では戻るのが遅れ、t ≈ 13070 で第 1 モードの割合が 0.98 まで戻る。",
  },
]);
