/**
 * 「やってみる」: 現象ページのベンチに置く、パラメータの組（プリセット）。
 * 各ページの src/content/phenomena/<slug>/presets.ts が default export する（無いページには出ない）。
 *
 * - params: sim.ts のパラメータの一部。書かなかったパラメータは既定値になる。値は範囲内で、step の格子に乗せる。
 * - note: そのパラメータで何が見えるかの 1 文。数学的な主張を含むので、同じフォルダの verify.test.ts に
 *   名前が「[やってみる] <label>」で始まるテストを置き、プリセットの値そのもので確かめる（tests/conventions.test.ts が確かめる）。
 *
 * src/lib に置かないのは、src/lib を変えると事前計算のハッシュ（scripts/precompute.ts）が変わるため。
 */
export interface Preset {
  /** ボタンに出す短い名前（ページの中で重ならない） */
  label: string;
  params: Readonly<Record<string, number>>;
  /** 何が見えるか（主張は verify.test.ts の「[やってみる] <label>」のテストが確かめる） */
  note: string;
}

export function definePresets(presets: readonly Preset[]): readonly Preset[] {
  return presets;
}

/** 既定値にプリセットを重ねたパラメータ */
export function presetValues(preset: Preset, defaults: Readonly<Record<string, number>>): Record<string, number> {
  return { ...defaults, ...preset.params };
}

/** 今のパラメータがプリセットと同じか（書かなかったパラメータは既定値と比べる） */
export function matchesPreset(preset: Preset, values: Readonly<Record<string, number>>, defaults: Readonly<Record<string, number>>): boolean {
  const target = presetValues(preset, defaults);
  return Object.keys(target).every((k) => values[k] === target[k]);
}

/** テスト名の頭（verify.test.ts に「[やってみる] <label>」で始まるテストを置く） */
export function presetTestPrefix(preset: Preset): string {
  return `[やってみる] ${preset.label}`;
}
