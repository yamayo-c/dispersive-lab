import type { APIRoute, GetStaticPaths } from "astro";
import { HERO_VIEWS, type HeroView } from "../../hero/view";
import { heroPngCached } from "../../viz/thumbnails";

/** トップの図の静止画 /spacetime/hero-wide.png・hero-tall.png（ビルド時に src/hero の計算を回して作る。src/viz/thumbnails.ts の heroPng） */
export const getStaticPaths = (() => Object.keys(HERO_VIEWS).map((variant) => ({ params: { variant } }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ params }) => {
  const png = await heroPngCached(params.variant as HeroView);
  return new Response(png, { headers: { "Content-Type": "image/png" } });
};
