/**
 * 道筋（どの順に読むか）: 現象ページの段階（level）と前提（requires）。
 * トップの「どこから読むか」の図（ブラウザの <script> を含む）と、現象ページの帯（段階・前提）と
 * 「この先で使われるところ」が使う。DOM には触れない。ブラウザに zod を持ち込まないよう、frontmatter の
 * スキーマは pageSchema.ts に分けてある。
 */

/** 段階: 読むのに使う道具。数字が大きいほど要る知識が多い */
export const LEVELS = [
  { level: 0, label: "式なしで見る" },
  { level: 1, label: "微積分とフーリエ級数で読める" },
  { level: 2, label: "フーリエ変換と Lᵖ ノルムを使う" },
  { level: 3, label: "関数空間での評価を使う" },
] as const;

export type Level = (typeof LEVELS)[number]["level"];

export function levelLabel(level: number): string {
  const l = LEVELS.find((x) => x.level === level);
  if (!l) throw new Error(`段階 ${level} は無い`);
  return l.label;
}

export interface PathNode {
  id: string;
  data: { level: number; requires: readonly string[]; equations: readonly string[]; published: string; linear?: boolean };
}

/**
 * 道筋の規則を破っているところを返す（空なら問題なし）。
 * - requires は実在するページで、自分自身でない
 * - 前提の段階は自分の段階以下（前提のほうが難しい道筋は作らない）
 * - 前提をたどって自分に戻らない（循環しない）
 */
export function pathwayErrors(nodes: readonly PathNode[]): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const errors: string[] = [];
  for (const n of nodes) {
    for (const r of n.data.requires) {
      const req = byId.get(r);
      if (r === n.id) errors.push(`${n.id}: 自分自身を前提にしている`);
      else if (!req) errors.push(`${n.id}: 前提の ${r} というページが無い`);
      else if (req.data.level > n.data.level) errors.push(`${n.id}（段階 ${n.data.level}）: 前提の ${r} の段階 ${req.data.level} のほうが高い`);
    }
  }
  // 循環: 深さ優先で、たどっている途中のページに戻ったら循環
  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string, trail: string[]) => {
    if (state.get(id) === "done") return;
    if (state.get(id) === "visiting") {
      errors.push(`前提が循環している: ${[...trail.slice(trail.indexOf(id)), id].join(" → ")}`);
      return;
    }
    state.set(id, "visiting");
    for (const r of byId.get(id)?.data.requires ?? []) if (byId.has(r) && r !== id) visit(r, [...trail, id]);
    state.set(id, "done");
  };
  for (const n of nodes) visit(n.id, []);
  return errors;
}

/** このページを直接の前提にしているページ（この先で使われるところ）。元の並び順のまま */
export function dependents<T extends PathNode>(nodes: readonly T[], id: string): T[] {
  return nodes.filter((n) => n.data.requires.includes(id));
}

/** 前提をたどって行けるページ全部（自分は含まない）。forward = true なら「この先」をたどる */
export function reachable(nodes: readonly PathNode[], id: string, forward: boolean): Set<string> {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    for (const n of nodes) {
      const nexts = forward ? (n.data.requires.includes(cur) ? [n.id] : []) : n.id === cur ? [...n.data.requires] : [];
      for (const x of nexts) {
        if (x !== id && !seen.has(x)) {
          seen.add(x);
          stack.push(x);
        }
      }
    }
  }
  return seen;
}

/**
 * 線形の方程式だけを扱うページか（道筋の図の上下の段を分ける）。
 * frontmatter の linear があればそれに従い、無ければ equations が線形 Schrödinger だけのときに線形とする。
 */
export function isLinear(n: PathNode): boolean {
  if (n.data.linear !== undefined) return n.data.linear;
  return n.data.equations.every((q) => q === "linear-schrodinger");
}

export interface MapColumn<T> {
  level: number;
  label: string;
  /** 線形の段と非線形の段。各段は前提が先に来る順（同じ深さなら公開日の古い順、同じ日は slug の順） */
  linear: T[];
  nonlinear: T[];
}

/**
 * 道筋の図の列: ページのある段階だけを、段階の順に並べる。
 * 列の中は、同じ段階の中での前提の深さ（同じ段階の前提を何段たどれるか）の浅い順。
 */
export function mapColumns<T extends PathNode>(nodes: readonly T[]): MapColumn<T>[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = new Map<string, number>();
  const depthOf = (id: string, guard: Set<string>): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    const n = byId.get(id);
    if (!n || guard.has(id)) return 0;
    guard.add(id);
    let d = 0;
    for (const r of n.data.requires) {
      const req = byId.get(r);
      if (req && req.data.level === n.data.level) d = Math.max(d, depthOf(r, guard) + 1);
    }
    guard.delete(id);
    depth.set(id, d);
    return d;
  };
  const order = (a: T, b: T) =>
    depthOf(a.id, new Set()) - depthOf(b.id, new Set()) ||
    (a.data.published < b.data.published ? -1 : a.data.published > b.data.published ? 1 : 0) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return LEVELS.filter((l) => nodes.some((n) => n.data.level === l.level)).map((l) => {
    const inLevel = nodes.filter((n) => n.data.level === l.level).sort(order);
    return { level: l.level, label: l.label, linear: inLevel.filter(isLinear), nonlinear: inLevel.filter((n) => !isLinear(n)) };
  });
}
