import { kdvTwoSoliton } from "../../../lib/exact";
import { defineSim } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * KdV 方程式 u_t + 6uu_x + u_xxx = 0 に初期値 u₀ = A sech²(x − X0) を置き、
 * 逆散乱法の予言（Schrödinger 作用素 L = −∂² − u₀ の束縛状態からソリトンの個数・高さ・速さ）と比べる。
 *
 * L ψ = −κ² ψ の束縛状態は、A = s(s+1)（s > 0）とおくと κ_n = s − n + 1（n = 1, 2, …, κ_n > 0）。
 * 1 つの κ が、高さ 2κ²・速さ 4κ² のソリトン 2κ² sech²(κ(x − x₀ − 4κ²t)) になる（k = 2κ とすると
 * src/lib/exact.ts の kdvSoliton と同じ）。s が整数のときは反射係数が 0 で、放射の出ない s ソリトン解になる。
 *
 * 区間は長さ 200 の周期区間 [−100, 100)。初期値の中心を X0 = −50 に置く（ソリトンは右へ、放射は左へ進む）。
 * いちばん速いソリトン（A = 12 で速さ 36）は t = 3 に x ≈ 58 まで進む。
 *
 * 非線形項には 2/3 則のエイリアス除去を入れる。除去なしだと、格子点を半分（N = 1024）にした A = 12 の計算が
 * エイリアスで崩れる（山が 10 個以上に割れる）。除去ありなら N = 1024 でも山は 3 個のまま。
 * 時間刻みは 1.5e-4（3e-4 では A = 12 で ∫u² が 0.4% 減る）。
 */
export const LENGTH = 200;
export const N = 2048;
export const DT = 1.5e-4;
export const T_END = 3;
/** 初期値の中心 */
export const X0 = -50;

/** A = s(s+1) を満たす s > 0 */
export function sOf(A: number): number {
  return (-1 + Math.sqrt(1 + 4 * A)) / 2;
}

/** 束縛状態の κ_n = s − n + 1 > 0（大きい順） */
export function kappas(A: number): number[] {
  const s = sOf(A);
  const out: number[] = [];
  for (let n = 1; s - n + 1 > 1e-12; n++) out.push(s - n + 1);
  return out;
}

/** s が整数（A = 2, 6, 12, …）か。このとき放射が出ない */
export function isReflectionless(A: number): boolean {
  const s = sOf(A);
  return Math.abs(s - Math.round(s)) < 1e-9;
}

/**
 * s = 1, 2 の厳密解（反射のない 1・2 ソリトン解）。それ以外は undefined。
 * s = 1: 2 sech²(x − X0 − 4t)。
 * s = 2: 6 sech² y = 2 ∂² log cosh³ y で、cosh³ y ∝ e^{−3y}(1 + 3e^{2y} + 3e^{4y} + e^{6y}) なので、
 *   広田の τ = 1 + e^{η₁} + e^{η₂} + A₁₂ e^{η₁+η₂}（k₁ = 4, k₂ = 2, A₁₂ = 1/9, e^{η_i⁰} = 3）の t = 0 と一致する。
 */
export function exactSolution(A: number): ((x: number, t: number) => number) | undefined {
  const s = sOf(A);
  if (!isReflectionless(A)) return undefined;
  if (Math.round(s) === 1) {
    return (x, t) => {
      const c = 1 / Math.cosh(x - X0 - 4 * t);
      return 2 * c * c;
    };
  }
  if (Math.round(s) === 2) {
    // η_i = k_i (x − X0) − k_i³ t + log 3 = k_i x − k_i³ t + (log 3 − k_i X0)
    return (x, t) => kdvTwoSoliton(4, 2, x, t, Math.log(3) - 4 * X0, Math.log(3) - 2 * X0);
  }
  return undefined;
}

export default defineSim({
  params: [
    {
      key: "A",
      label: "初期値の高さ A",
      min: 0.5,
      max: 12,
      step: 0.25,
      default: 10,
      description: "u₀ = A sech² x。A = s(s+1) の s から、ソリトンは ⌈s⌉ 個、高さ 2κ²（κ = s, s − 1, …）と予言される。A = 2, 6, 12 では放射が出ない",
    },
  ],
  setup(p) {
    const A = p.A ?? 10;
    const ks = kappas(A);
    const top = 2 * ks[0]! * ks[0]!;
    const exact = exactSolution(A);
    return {
      kind: "kdv",
      grid: makeGrid(N, LENGTH),
      dt: DT,
      stepsPerFrame: 16,
      tEnd: T_END,
      initial: (x) => {
        const c = 1 / Math.cosh(x - X0);
        return A * c * c;
      },
      ...(exact ? { exact } : {}),
      // 予言した速さ 4κ² で進んだ場合の位置（相互作用による位置のずれは含まない）
      markers: (t) => ks.map((k, i) => ({ x: X0 + 4 * k * k * t, label: `${i + 1}: 高さ ${Number((2 * k * k).toPrecision(3))}` })),
      yRange: [-0.1 * top, 1.15 * top],
      dealias: true,
    };
  },
});
