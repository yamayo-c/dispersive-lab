import { definePresets } from "../../../site/presets";
import { STOP_TIMES } from "./sim";

/** 「やってみる」（src/site/presets.ts）。主張は verify.test.ts の「[やってみる] …」のテストが確かめる */
export default definePresets([
  {
    label: "半周期で止める",
    params: { stop: STOP_TIMES.findIndex((s) => s.rational?.p === 1 && s.rational.q === 2) },
    note: "t = π では、初めの段差がそのまま半周期（π）ずれた形になる。",
  },
  {
    label: "無理数の時刻で止める",
    params: { stop: STOP_TIMES.findIndex((s) => s.tau === Math.SQRT1_2) },
    note: "t = 2π/√2 では階段にならず、格子点を増やすほどギザギザ（全変動）が増え続ける。",
  },
]);
