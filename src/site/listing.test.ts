import { describe, expect, it } from "vitest";
import { newestFirst } from "../lib/frontmatter";
import { daysBetween, DEFAULT_SORT, isFresh, newestOrder, newPages, parseSort, resolveSort, sortToQuery, tokyoDate } from "./listing";

const page = (id: string, published: string) => ({ id, data: { published } });

describe("並べ方", () => {
  it("知っている値だけを読む", () => {
    expect(parseSort("new")).toBe("new");
    expect(parseSort("level")).toBe("level");
    expect(parseSort("NEW")).toBeNull();
    expect(parseSort("")).toBeNull();
    expect(parseSort(null)).toBeNull();
  });

  it("URL → 覚えた値 → 既定（段階順）の順に決める", () => {
    expect(resolveSort("new", "level")).toBe("new");
    expect(resolveSort("level", "new")).toBe("level");
    expect(resolveSort(null, "new")).toBe("new");
    expect(resolveSort("bogus", "new")).toBe("new");
    expect(resolveSort(null, "bogus")).toBe(DEFAULT_SORT);
    expect(DEFAULT_SORT).toBe("level");
  });

  it("URL には新しい順だけを書き、ほかのキー（絞り込み）は残す", () => {
    const base = new URLSearchParams("eq=nls&sort=new&tag=soliton");
    expect(sortToQuery("level", base).toString()).toBe("eq=nls&tag=soliton");
    expect(sortToQuery("new", new URLSearchParams("eq=nls")).toString()).toBe("eq=nls&sort=new");
  });

  it("新しい順は src/lib の newestFirst と同じ並び", () => {
    const pages = [page("b", "2026-11-23"), page("a", "2026-11-23"), page("c", "2026-11-29"), page("d", "2026-11-01")];
    expect(newestOrder(pages).map((p) => p.id)).toEqual([...pages].sort(newestFirst).map((p) => p.id));
    expect(newestOrder(pages).map((p) => p.id)).toEqual(["c", "a", "b", "d"]);
  });
});

describe("新着", () => {
  it("日付は日本時間で数える", () => {
    // 2026-11-29 15:30 UTC = 2026-11-30 00:30 JST
    expect(tokyoDate(new Date("2026-11-29T15:30:00Z"))).toBe("2026-11-30");
    expect(tokyoDate(new Date("2026-11-29T14:59:00Z"))).toBe("2026-11-29");
    expect(daysBetween("2026-11-29", "2026-12-01")).toBe(2);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });

  it("今日から 30 日以内が新しい", () => {
    expect(isFresh("2026-11-01", "2026-12-01")).toBe(true);
    expect(isFresh("2026-10-31", "2026-12-01")).toBe(false);
    expect(isFresh("2026-12-02", "2026-12-01")).toBe(true);
  });

  it("新しい順に 3 件。3 件目と同じ日のページは揃えて含める", () => {
    const pages = [
      page("a", "2026-11-29"),
      page("b", "2026-11-28"),
      page("c", "2026-11-27"),
      page("d", "2026-11-27"),
      page("e", "2026-11-26"),
    ];
    expect(newPages(pages, "2026-11-29").map((p) => p.id)).toEqual(["a", "b", "c", "d"]);
    expect(newPages(pages.slice(0, 2), "2026-11-29").map((p) => p.id)).toEqual(["a", "b"]);
    expect(newPages(pages, "2026-11-29", 1).map((p) => p.id)).toEqual(["a"]);
    expect(newPages(pages, "2026-11-29", 0)).toEqual([]);
  });

  it("古くなったページは件数に足りなくても含めない", () => {
    const pages = [page("a", "2026-11-29"), page("b", "2026-10-01"), page("c", "2026-09-01")];
    expect(newPages(pages, "2026-11-30").map((p) => p.id)).toEqual(["a"]);
    expect(newPages(pages, "2027-02-01")).toEqual([]);
  });
});
