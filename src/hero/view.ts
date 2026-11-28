/**
 * トップの図の見え方（横長と縦長）。ビルド時の静止画（src/viz/thumbnails.ts の heroPng）と、
 * ブラウザで描き直す時空図（src/components/HeroSpread.tsx）が同じ範囲を使う。
 *
 * - wide: 広い画面。題名が左に、つまみが右下に重なるので、x = 0 をその間（左から 6 割弱）に置く。
 * - tall: 狭い画面（47.99rem 以下）。x = 0 を真ん中に置く。
 * image は静止画の大きさ、canvas はブラウザで描き直すときの内部の解像度（縦横の比は同じ）。
 */
export const HERO_VIEWS = {
  wide: { image: { width: 1920, height: 960 }, canvas: { width: 960, height: 480 }, xRange: [-46, 34] as const },
  tall: { image: { width: 800, height: 1000 }, canvas: { width: 480, height: 600 }, xRange: [-14, 14] as const },
};

export type HeroView = keyof typeof HERO_VIEWS;

/** 狭い画面の境（global.css の 47.99rem と揃える） */
export const NARROW_QUERY = "(max-width: 47.99rem)";
