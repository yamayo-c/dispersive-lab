import { describe, expect, it } from "vitest";
import { dependents, isLinear, levelLabel, mapColumns, pathwayErrors, reachable, type PathNode } from "./pathway";

const node = (id: string, level: number, requires: string[] = [], equations: string[] = ["nls"], published = "2026-11-23"): PathNode => ({
  id,
  data: { level, requires, equations, published },
});

describe("道筋の規則", () => {
  it("問題のない道筋は空を返す", () => {
    expect(pathwayErrors([node("a", 1), node("b", 1, ["a"]), node("c", 2, ["a", "b"])])).toEqual([]);
  });

  it("無いページ・自分自身・段階の高い前提を見つける", () => {
    const errors = pathwayErrors([node("a", 2), node("b", 1, ["a"]), node("c", 1, ["c"]), node("d", 1, ["zzz"])]);
    expect(errors).toHaveLength(3);
    expect(errors.some((e) => e.startsWith("b（段階 1）"))).toBe(true);
    expect(errors.some((e) => e.startsWith("c: 自分自身"))).toBe(true);
    expect(errors.some((e) => e.includes("zzz"))).toBe(true);
  });

  it("循環を見つける", () => {
    const errors = pathwayErrors([node("a", 1, ["c"]), node("b", 1, ["a"]), node("c", 1, ["b"])]);
    expect(errors.some((e) => e.startsWith("前提が循環している"))).toBe(true);
  });
});

describe("たどる", () => {
  const nodes = [node("a", 1), node("b", 1, ["a"]), node("c", 2, ["b"]), node("d", 2, ["a"]), node("e", 3)];

  it("この先で使われるところ（直接だけ）", () => {
    expect(dependents(nodes, "a").map((n) => n.id)).toEqual(["b", "d"]);
    expect(dependents(nodes, "e")).toEqual([]);
  });

  it("前提とこの先を最後までたどる（自分は含まない）", () => {
    expect([...reachable(nodes, "c", false)].sort()).toEqual(["a", "b"]);
    expect([...reachable(nodes, "a", true)].sort()).toEqual(["b", "c", "d"]);
    expect(reachable(nodes, "e", true).size).toBe(0);
  });
});

describe("道筋の図の列", () => {
  it("ページのある段階だけを段階の順に並べ、線形と非線形に分ける", () => {
    const cols = mapColumns([
      node("nl2", 2, ["l1"]),
      node("l1", 1, [], ["linear-schrodinger"]),
      node("nl1", 1, ["l1"]),
      node("nl3", 3, ["nl1"]),
    ]);
    expect(cols.map((c) => c.level)).toEqual([1, 2, 3]);
    expect(cols[0]!.linear.map((n) => n.id)).toEqual(["l1"]);
    expect(cols[0]!.nonlinear.map((n) => n.id)).toEqual(["nl1"]);
    expect(cols[0]!.label).toBe(levelLabel(1));
  });

  it("同じ段階の中では前提が先、同じ深さなら公開日の古い順", () => {
    const cols = mapColumns([
      node("late", 2, [], ["nls"], "2026-11-28"),
      node("child", 2, ["early"], ["nls"], "2026-11-20"),
      node("early", 2, [], ["nls"], "2026-11-24"),
    ]);
    expect(cols[0]!.nonlinear.map((n) => n.id)).toEqual(["early", "late", "child"]);
  });

  it("線形 Schrödinger だけを扱うページが線形", () => {
    expect(isLinear(node("x", 1, [], ["linear-schrodinger"]))).toBe(true);
    expect(isLinear(node("x", 1, [], ["linear-schrodinger", "nls"]))).toBe(false);
  });

  it("frontmatter の linear があれば equations よりそちらに従う", () => {
    const withFlag = (linear: boolean, equations: string[]): PathNode => ({
      id: "x",
      data: { level: 1, requires: [], equations, published: "2026-11-29", linear },
    });
    expect(isLinear(withFlag(true, ["linear-schrodinger", "kdv", "nlkg"]))).toBe(true);
    expect(isLinear(withFlag(false, ["linear-schrodinger"]))).toBe(false);
  });
});
