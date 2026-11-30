import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "質量が M[Q] より小さい",
    params: { mode: 0, a: 1.2 },
    note: "A = 1.2 では M/M[Q] = 0.66。山ははじめにわずかに高くなる（1.25 未満）が、そのあと広がって低くなり、t = 0.4 では max|u| が 1 を下回る。",
  },
  {
    label: "エネルギーが負",
    params: { mode: 0, a: 1.6 },
    note: "A = 1.6 では H ≈ −0.84 < 0。virial の放物線が 0 になる t ≈ 0.489 より前、t ≈ 0.2825 で max|u| が 6 に達し、計算を打ち切る。",
  },
  {
    label: "厳密な爆発解",
    params: { mode: 1 },
    note: "質量がちょうど M[Q] で H > 0 なのに t = 1 で爆発する解。t = 0.9 まで数値解は厳密解（破線）と重なり、相対 L² 誤差は 1e-3 未満にとどまる。",
  },
]);
