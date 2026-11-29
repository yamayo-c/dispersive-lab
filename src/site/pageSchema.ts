import { z } from "astro/zod";
import { phenomenonSchema } from "../lib/frontmatter";

/**
 * 現象ページの frontmatter のスキーマ全体 = src/lib/frontmatter.ts の phenomenonSchema + 道筋の項目（level・requires）。
 * コレクション（src/content.config.ts）とテスト（tests/conventions.test.ts）が使う。
 *
 * 道筋の項目を src/lib/frontmatter.ts ではなくここに置くのは、src/lib を変えると事前計算のハッシュ
 * （scripts/precompute.ts）が変わり、計算に関係のない変更で Cloud Run の再計算が走るため。
 * 段階の名前と道筋の規則は pathway.ts。書き方は docs/adding-a-phenomenon.md の「段階と前提」。
 */

export const pathwayFields = {
  /** 段階（LEVELS の level）。docs/adding-a-phenomenon.md の「段階と前提」 */
  level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  /** 前提: 先に読んでおくとよいページの slug。直接の前提だけを書く（前提の前提は書かない） */
  requires: z
    .array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "requires にはページの slug（フォルダ名）を書く"))
    .default([])
    .refine((a) => new Set(a).size === a.length, "requires に同じものを 2 回書かない"),
  /**
   * 線形の方程式だけを扱うページなら true（道筋の図で「線形の方程式」の段に置く）。
   * 省略時は equations が線形 Schrödinger だけのときに線形とみなす。KdV や NLKG の非線形項を落とした
   * 線形の方程式（Airy、線形 Klein–Gordon）だけを扱うページのように、equations の語が非線形の名前でも
   * 中身が線形のときに書く。
   */
  linear: z.boolean().optional(),
};

export const pageSchema = phenomenonSchema.extend(pathwayFields);
