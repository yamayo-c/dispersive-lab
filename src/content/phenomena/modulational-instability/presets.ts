import { definePresets } from "../../../site/presets";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "低い山",
    params: { a: 0.05 },
    note: "a = 0.05 では、立ち上がる山の高さは 1 + 2√(2a) ≈ 1.63 で、そのあと平面波に戻る。",
  },
  {
    label: "Peregrine に近づく",
    params: { a: 0.45 },
    note: "a = 0.45 では山の高さが 1 + 2√(2a) ≈ 2.90 まで上がる（a → 1/2 の Peregrine 解では 3）。そのあと平面波に戻る。",
  },
]);
