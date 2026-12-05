/**
 * 現象ページのフォルダ規約を確かめる（docs/adding-a-phenomenon.md）。
 *
 * - src/content/phenomena/<slug>/ に index.mdx・verify.test.ts と、sim.ts・precompute.ts の少なくとも一方がある
 * - slug は英小文字・数字・ハイフンだけ
 * - index.mdx の frontmatter がスキーマ（src/lib/frontmatter.ts。preprint、equations・tags の語彙を含む）に合う
 * - sim.ts があれば、その default export が SimDefinition として使え、既定値で setup できる
 * - verify.test.ts に [保存量]・[収束]・[厳密解] のどれかの付いたテストがある
 * - index.mdx の verification に書いた種類ごとに、対応する付箋のテストがある
 * - 道筋（level・requires。src/site/pathway.ts）: 前提は実在するページで、前提の段階は自分以下、循環しない
 * - presets.ts（「やってみる」。src/site/presets.ts）があれば: 2〜3 個で、パラメータは sim.ts の範囲内で step に乗り、
 *   それぞれに「[やってみる] <label>」で始まるテストが verify.test.ts にある
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { arxivUrl, formatDate, newestFirst } from "../src/lib/frontmatter";
import { pageSchema as phenomenonSchema } from "../src/site/pageSchema";
import { pathwayErrors } from "../src/site/pathway";
import { presetTestPrefix, presetValues, type Preset } from "../src/site/presets";
import { clampParam, defaultParams, totalSteps, type SimDefinition } from "../src/lib/simulation";

const ROOT = join(import.meta.dirname, "..", "src", "content", "phenomena");
const TAG = { conservation: "[保存量]", convergence: "[収束]", exact: "[厳密解]" } as const;

/** index.mdx の frontmatter（--- で囲んだ YAML）を読む */
function readFrontmatter(dir: string): unknown {
  const mdx = readFileSync(join(dir, "index.mdx"), "utf8");
  const yaml = mdx.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (yaml === undefined) throw new Error(`${dir}/index.mdx に frontmatter がない`);
  return parseYaml(yaml);
}

const slugs = readdirSync(ROOT).filter((name) => statSync(join(ROOT, name)).isDirectory());

describe("frontmatter のスキーマ", () => {
  const base = {
    title: "t",
    summary: "s",
    equation: "e",
    published: "2026-11-23",
    equations: ["nls"],
    level: 1,
    verification: [{ kind: "exact", description: "d" }],
  };

  it("level は 0〜3 の整数で必須。requires は slug の並びで、省くと空", () => {
    expect(phenomenonSchema.parse(base).requires).toEqual([]);
    expect(phenomenonSchema.safeParse({ ...base, requires: ["nls-soliton", "gaussian-dispersion"] }).success).toBe(true);
    for (const bad of [
      { level: undefined },
      { level: 4 },
      { level: -1 },
      { level: 1.5 },
      { level: "1" },
      { requires: ["NLS Soliton"] }, // 題名ではなく slug を書く
      { requires: ["nls-soliton", "nls-soliton"] },
      { requires: "nls-soliton" },
    ]) {
      expect(phenomenonSchema.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("equations と tags は src/site/taxonomy.ts の語彙だけ", () => {
    expect(phenomenonSchema.parse(base).tags).toEqual([]);
    expect(phenomenonSchema.safeParse({ ...base, tags: ["soliton", "exact-solution"] }).success).toBe(true);
    for (const bad of [
      { equations: [] }, // 1 つ以上
      { equations: undefined },
      { equations: ["NLS"] }, // label ではなくキーを書く
      { equations: ["nls", "nls"] },
      { tags: ["ソリトン"] },
      { tags: ["unknown-tag"] },
      { tags: ["soliton", "soliton"] },
      { tags: ["nls"] }, // 方程式はタグにしない
    ]) {
      expect(phenomenonSchema.safeParse({ ...base, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("preprint は arXiv の番号と版。省いてよい", () => {
    expect(phenomenonSchema.parse(base).preprint).toBeUndefined();
    const ok = phenomenonSchema.parse({ ...base, preprint: { arxiv: "2401.01234", version: 2 } });
    expect(arxivUrl(ok.preprint!)).toBe("https://arxiv.org/abs/2401.01234v2");
    for (const arxiv of ["2401.0123", "math/0601001", "math.AP/0601001"]) {
      expect(phenomenonSchema.safeParse({ ...base, preprint: { arxiv, version: 1 } }).success, arxiv).toBe(true);
    }
  });

  it("preprint の不正な書き方を通さない", () => {
    for (const preprint of [
      { arxiv: "2401.01234v2", version: 2 }, // 版は version に書く
      { arxiv: "arXiv:2401.01234", version: 1 },
      { arxiv: "2401.01234" }, // 版がない
      { arxiv: "2401.01234", version: 0 },
      { arxiv: "2401.01234", version: 1.5 },
      { arxiv: "2401.01234", version: 1, url: "https://arxiv.org/" }, // 余計なキー
    ]) {
      expect(phenomenonSchema.safeParse({ ...base, preprint }).success, JSON.stringify(preprint)).toBe(false);
    }
  });

  it("published は YYYY-MM-DD の実在する日。文字列でも Date でも同じ文字列になる", () => {
    expect(phenomenonSchema.parse(base).published).toBe("2026-11-23");
    expect(phenomenonSchema.parse({ ...base, published: new Date("2026-11-23T00:00:00Z") }).published).toBe("2026-11-23");
    expect(formatDate("2026-01-05")).toBe("2026年1月5日");
    for (const published of [undefined, "2026-02-30", "2026-13-01", "2026/11/23", "2026-11-23T10:00", "26-11-23", 20261123]) {
      expect(phenomenonSchema.safeParse({ ...base, published }).success, String(published)).toBe(false);
    }
  });

  it("一覧は公開日の新しい順で、同じ日は slug の順", () => {
    const e = (id: string, published: string) => ({ id, data: { published } });
    const sorted = [e("b", "2026-11-23"), e("c", "2026-11-25"), e("a", "2026-11-23"), e("d", "2025-12-31")].sort(newestFirst);
    expect(sorted.map((x) => x.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("現象ページのフォルダ規約", () => {
  it("現象ページが 1 つ以上ある", () => {
    expect(slugs.length).toBeGreaterThan(0);
  });

  it("道筋: 前提（requires）は実在するページで、前提の段階は自分以下で、循環しない", () => {
    const nodes = slugs.map((id) => ({ id, data: phenomenonSchema.parse(readFrontmatter(join(ROOT, id))) }));
    expect(pathwayErrors(nodes)).toEqual([]);
  });

  for (const slug of slugs) {
    describe(slug, () => {
      const dir = join(ROOT, slug);

      it("slug は英小文字・数字・ハイフンだけ", () => {
        expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      });

      const hasSim = existsSync(join(dir, "sim.ts"));

      it("index.mdx・verify.test.ts と、sim.ts・precompute.ts の少なくとも一方がある", () => {
        for (const f of ["index.mdx", "verify.test.ts"]) {
          expect(existsSync(join(dir, f)), `${slug}/${f}`).toBe(true);
        }
        expect(hasSim || existsSync(join(dir, "precompute.ts")), `${slug}/sim.ts か precompute.ts`).toBe(true);
      });

      it("index.mdx の frontmatter がスキーマに合う（preprint を含む）", () => {
        const result = phenomenonSchema.safeParse(readFrontmatter(dir));
        expect(result.success, result.error?.message).toBe(true);
      });

      it.runIf(hasSim)("sim.ts の既定値で setup でき、tEnd が dt の整数倍で、格子点数が 2 のべき", async () => {
        const mod = (await import(`../src/content/phenomena/${slug}/sim.ts`)) as { default: SimDefinition };
        const def = mod.default;
        for (const p of def.params) {
          expect(p.key, "パラメータ名は URL に使うので英数字").toMatch(/^[A-Za-z][A-Za-z0-9]*$/);
          expect(p.min <= p.default && p.default <= p.max, `${p.key} の既定値が範囲内`).toBe(true);
        }
        const setup = def.setup(defaultParams(def));
        expect(() => totalSteps(setup)).not.toThrow();
        expect(Math.log2(setup.grid.n) % 1).toBe(0);
        expect(setup.stepsPerFrame).toBeGreaterThanOrEqual(1);
      });

      it.runIf(existsSync(join(dir, "presets.ts")))(
        "presets.ts（やってみる）: sim.ts があり、2〜3 個で名前が重ならず、パラメータは範囲内で step に乗り、それぞれに「[やってみる] <label>」のテストがある",
        async () => {
          expect(hasSim, "presets.ts は sim.ts のあるページだけ").toBe(true);
          const presets = ((await import(`../src/content/phenomena/${slug}/presets.ts`)) as { default: readonly Preset[] }).default;
          const def = ((await import(`../src/content/phenomena/${slug}/sim.ts`)) as { default: SimDefinition }).default;
          const test = readFileSync(join(dir, "verify.test.ts"), "utf8");
          expect(presets.length).toBeGreaterThanOrEqual(2);
          expect(presets.length).toBeLessThanOrEqual(3);
          expect(new Set(presets.map((p) => p.label)).size).toBe(presets.length);
          for (const p of presets) {
            expect(p.note.trim().length, `${p.label} の note`).toBeGreaterThan(0);
            for (const [k, v] of Object.entries(p.params)) {
              const spec = def.params.find((q) => q.key === k);
              expect(spec, `${p.label}: パラメータ ${k} が sim.ts に無い`).toBeDefined();
              expect(clampParam(spec!, v), `${p.label}: ${k} = ${v} が範囲外か step に乗っていない`).toBe(v);
            }
            expect(() => totalSteps(def.setup(presetValues(p, defaultParams(def))))).not.toThrow();
            expect(test.includes(presetTestPrefix(p)), `verify.test.ts に「${presetTestPrefix(p)}」で始まるテストが無い`).toBe(true);
          }
        },
      );

      it("verify.test.ts に数値検証の付箋（[保存量]・[収束]・[厳密解]）付きのテストがあり、index.mdx の verification と対応している", () => {
        const test = readFileSync(join(dir, "verify.test.ts"), "utf8");
        const kinds = phenomenonSchema.parse(readFrontmatter(dir)).verification.map((v) => v.kind);
        expect(Object.values(TAG).some((t) => test.includes(t))).toBe(true);
        for (const k of new Set(kinds)) {
          expect(test.includes(TAG[k]), `verification に ${k} があるのに ${TAG[k]} のテストがない`).toBe(true);
        }
      });
    });
  }
});
