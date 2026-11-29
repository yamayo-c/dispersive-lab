/**
 * トップの一覧の並べ方と新着（トップのページと <script> が使う。DOM と zod に触れない）。
 *
 * 並べ方:
 * - 「段階順」（level）: 段階の順、同じ段階の中は前提が先（pathway.ts の levelSections）。既定。初めての読者がそのまま上から読める順。
 * - 「新しい順」（new）: 公開日の新しい順（同じ日は slug の順。src/lib/frontmatter.ts の newestFirst）。
 * 状態は URL のクエリ ?sort=new に持ち（段階順は既定なので書かない）、読み手が選んだ方を localStorage に覚える。
 * 決める順は URL → 覚えた値 → 既定。
 *
 * 新着（「新」の印と 1 行の新着）:
 * - 公開日の新しい順に NEW_LIMIT 件まで。その最後のページと同じ日のページは揃えて含める（同じ日に出たのに片方だけ印が付かないように）。
 * - ただし、今日から NEW_DAYS 日より前に公開したものは含めない（更新が止まっても「新」が残り続けないように）。
 * - 「今日」は日本時間の日付。ビルドの日で決めて HTML に出し、ブラウザでは開いた日で数え直して古くなった印を消す。
 */

export const SORTS = ["level", "new"] as const;
export type Sort = (typeof SORTS)[number];
export const DEFAULT_SORT: Sort = "level";
export const SORT_LABELS: Record<Sort, string> = { level: "段階順", new: "新しい順" };
/** localStorage のキー */
export const SORT_STORAGE_KEY = "dispersive-lab:sort";

export const NEW_LIMIT = 3;
export const NEW_DAYS = 30;

/** 並べ方の値を読む。知らない値・空は null */
export function parseSort(v: string | null | undefined): Sort | null {
  return (SORTS as readonly string[]).includes(v ?? "") ? (v as Sort) : null;
}

/** URL のクエリ → 覚えた値 → 既定 の順で並べ方を決める */
export function resolveSort(fromUrl: string | null | undefined, fromStorage: string | null | undefined): Sort {
  return parseSort(fromUrl) ?? parseSort(fromStorage) ?? DEFAULT_SORT;
}

/** 並べ方を URL のクエリに書く（既定の段階順なら消す。ほかのキーは残す） */
export function sortToQuery(sort: Sort, base?: URLSearchParams): URLSearchParams {
  const q = new URLSearchParams(base);
  q.delete("sort");
  if (sort !== DEFAULT_SORT) q.set("sort", sort);
  return q;
}

/** 日本時間の今日の日付（YYYY-MM-DD） */
export function tokyoDate(now: Date): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** YYYY-MM-DD の 2 つの日付の差（to − from、日） */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** 今日から数えて days 日以内の公開か（未来の日付も含める） */
export function isFresh(published: string, today: string, days = NEW_DAYS): boolean {
  return daysBetween(published, today) <= days;
}

interface Dated {
  id: string;
  data: { published: string };
}

/** 公開日の新しい順（同じ日は slug の順）。src/lib/frontmatter.ts の newestFirst と同じ規則 */
export function newestOrder<T extends Dated>(nodes: readonly T[]): T[] {
  return [...nodes].sort(
    (a, b) => (a.data.published < b.data.published ? 1 : a.data.published > b.data.published ? -1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/** 新着のページ（新しい順）。規則はファイルの先頭 */
export function newPages<T extends Dated>(nodes: readonly T[], today: string, limit = NEW_LIMIT, days = NEW_DAYS): T[] {
  const sorted = newestOrder(nodes).filter((n) => isFresh(n.data.published, today, days));
  if (limit <= 0) return [];
  if (sorted.length <= limit) return sorted;
  const cutoff = sorted[limit - 1]!.data.published;
  return sorted.filter((n) => n.data.published >= cutoff);
}
