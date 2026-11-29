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

/**
 * 式を知らない読者向けに軽く見せるページか（段階 0「式なしで見る」）。現象ページの枠（PhenomenonLayout.astro）が使い、
 * 本文をベンチより先に出す・方程式を「式で見る」にたたむ・ベンチは主な操作だけを見せる（Simulation.tsx の simple）。
 * frontmatter に別の項目を持たず段階から決めるのは、段階 0 の定義（本文に式が無くても読める）がそのまま見せ方を決めるため。
 */
export function isFormulaFree(level: number): boolean {
  return level === 0;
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

/** 入口のページ（前提が無い）。トップの道筋の図で「ここから」の印を付ける */
export function isEntry(n: PathNode): boolean {
  return n.data.requires.length === 0;
}

/**
 * 線形の方程式だけを扱うページか（道筋の図の上下の段を分ける）。
 * frontmatter の linear があればそれに従い、無ければ equations が線形 Schrödinger だけのときに線形とする。
 */
export function isLinear(n: PathNode): boolean {
  if (n.data.linear !== undefined) return n.data.linear;
  return n.data.equations.every((q) => q === "linear-schrodinger");
}

/**
 * 道筋の図でこの段階を線形／非線形の段に分けるか。段階 0（式なしで見る）は分けない:
 * 式を読まずに見るページは線形も非線形も並べて見せる入口なので、どちらかの段に置くと
 * 「線形だけ」「非線形だけ」の話に見えてしまう（時空図の読み方は両方を扱う）。
 */
export function splitsByLinearity(level: number): boolean {
  return level > 0;
}

export interface LevelSection<T> {
  level: number;
  label: string;
  /** 前提が先に来る順（同じ段階の前提の深さの浅い順。同じ深さなら公開日の古い順、同じ日は slug の順） */
  nodes: T[];
}

/**
 * 段階順: ページのある段階だけを段階の順に並べ、段階の中は前提が先に来る順にする。
 * トップの一覧の「段階順」と、道筋の図の列（mapColumns）が使う。
 */
export function levelSections<T extends PathNode>(nodes: readonly T[]): LevelSection<T>[] {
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
  return LEVELS.filter((l) => nodes.some((n) => n.data.level === l.level)).map((l) => ({
    level: l.level,
    label: l.label,
    nodes: nodes.filter((n) => n.data.level === l.level).sort(order),
  }));
}

/** 段階順に 1 列に並べたもの */
export function levelOrder<T extends PathNode>(nodes: readonly T[]): T[] {
  return levelSections(nodes).flatMap((s) => s.nodes);
}

export interface MapColumn<T> extends LevelSection<T> {
  /** 線形と非線形の段に分けるか（splitsByLinearity）。分けないときは nodes をそのまま 1 つの欄に置く */
  split: boolean;
  /** 線形の段と非線形の段（split のときだけ中身がある）。各段は nodes と同じ順 */
  linear: T[];
  nonlinear: T[];
}

/** 道筋の図の列: 段階順（levelSections）の各段階を、線形と非線形の段に分ける */
export function mapColumns<T extends PathNode>(nodes: readonly T[]): MapColumn<T>[] {
  return levelSections(nodes).map((s) => {
    const split = splitsByLinearity(s.level);
    return {
      ...s,
      split,
      linear: split ? s.nodes.filter(isLinear) : [],
      nonlinear: split ? s.nodes.filter((n) => !isLinear(n)) : [],
    };
  });
}
