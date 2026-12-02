import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "質量が M[R] より小さい",
    params: { mode: 0, a: 2.6 },
    note: "A = 2.6 では M/M[R] = 0.91。山ははじめ 3.2 の手前まで高くなるが、そのあと広がって低くなり、t = 1 では max|u| が 1.9 を下回る。",
  },
  {
    label: "質量は超えるが t ≤ 1 では爆発しない",
    params: { mode: 0, a: 2.75 },
    note: "A = 2.75 では M/M[R] = 1.015 で、質量はしきい値を超えている。それでも t ≤ 1 では max|u| は 3.9 未満にとどまり、打ち切らない。質量が M[R] を超えるのは爆発の必要条件だが、十分条件ではない。",
  },
  {
    label: "厳密な爆発解",
    params: { mode: 1 },
    note: "質量がちょうど M[R] で H > 0 なのに t = 1 で爆発する解。t ≈ 0.724 で max|u| が 8 に達して打ち切るまで、数値解は厳密解（破線）と重なり、2 次元の相対 L² 誤差は 1e-3 未満にとどまる。",
  },
]);
