import { describe, expect, it } from "vitest";
import { dependents, isEntry, isFormulaFree, isLinear, levelLabel, levelOrder, levelSections, mapColumns, pathwayErrors, splitsByLinearity, type PathNode } from "./pathway";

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

describe("段階 0 と入口", () => {
  it("段階 0 は線形／非線形の段に分けず、1 つの欄に置く", () => {
    expect(splitsByLinearity(0)).toBe(false);
    expect(splitsByLinearity(1)).toBe(true);
    const cols = mapColumns([node("intro", 0, [], ["linear-schrodinger", "nls"]), node("l1", 1, ["intro"], ["linear-schrodinger"]), node("nl1", 1, ["l1"])]);
    expect(cols[0]!.split).toBe(false);
    expect(cols[0]!.nodes.map((n) => n.id)).toEqual(["intro"]);
    expect(cols[0]!.linear).toEqual([]);
    expect(cols[0]!.nonlinear).toEqual([]);
    expect(cols[1]!.split).toBe(true);
    expect(cols[1]!.linear.map((n) => n.id)).toEqual(["l1"]);
    expect(cols[1]!.nonlinear.map((n) => n.id)).toEqual(["nl1"]);
  });

  it("前提の無いページが入口", () => {
    expect(isEntry(node("a", 0))).toBe(true);
    expect(isEntry(node("b", 1, ["a"]))).toBe(false);
  });
});

describe("段階順", () => {
  const nodes = [
    node("nl2", 2, ["nl1"], ["nls"], "2026-11-20"),
    node("nl1", 1, ["l1"], ["nls"], "2026-11-20"),
    node("l1", 1, ["intro"], ["linear-schrodinger"], "2026-11-29"),
    node("intro", 0, [], ["nls"], "2026-11-29"),
    node("other2", 2, [], ["kdv"], "2026-11-21"),
  ];

  it("段階の順、段階の中は前提が先（公開日が新しくても前提は先）", () => {
    expect(levelOrder(nodes).map((n) => n.id)).toEqual(["intro", "l1", "nl1", "nl2", "other2"]);
    expect(levelSections(nodes).map((s) => [s.level, s.nodes.length])).toEqual([
      [0, 1],
      [1, 2],
      [2, 2],
    ]);
  });

  it("前提は段階順で必ず先に来る（いまのページで確かめる規則の一般形）", () => {
    const order = levelOrder(nodes).map((n) => n.id);
    for (const n of nodes) for (const r of n.data.requires) expect(order.indexOf(r)).toBeLessThan(order.indexOf(n.id));
  });

  it("道筋の図の各列は段階順と同じ並び", () => {
    for (const col of mapColumns(nodes)) {
      const inOrder = col.nodes.map((n) => n.id);
      expect(col.split ? [...col.linear, ...col.nonlinear].map((n) => n.id).sort() : inOrder).toEqual(col.split ? [...inOrder].sort() : inOrder);
      expect(col.linear.map((n) => n.id)).toEqual(inOrder.filter((id) => col.linear.some((n) => n.id === id)));
    }
  });
});

describe("見せ方", () => {
  it("段階 0 だけを式なしの見せ方にする", () => {
    expect([0, 1, 2, 3].map(isFormulaFree)).toEqual([true, false, false, false]);
  });
});
