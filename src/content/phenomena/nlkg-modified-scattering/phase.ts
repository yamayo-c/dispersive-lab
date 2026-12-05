import { createSolver, sampleInitialPair, type KleinGordonSetup } from "../../../lib/simulation";
import { gridSpacing } from "../../../solvers/grid";
import { FreeKleinGordon } from "../../../solvers/kleinGordon";

/**
 * x = 0 での複素振幅の測り方（ページの「位相のずれ」の図と verify.test.ts が共用する）。
 *
 * 漸近形 u ≈ t^{−1/2} Re[B e^{it}]（x = 0 では ρ = √(t² − x²) = t）から、u_t ≈ −t^{−1/2} Im[B e^{it}] なので
 *
 *     B(t) = √t (u(t, 0) − i u_t(t, 0)) e^{−it}
 *
 * とおく（漸近形からの誤差は O(1/t)）。線形の解では B は定数に近づき、非線形の解では |B| が定数のまま
 * arg B が −(3λ/8)|B|² log t で動く。
 */

/** x = 0 の時系列: 時刻と、その時刻の u(t, 0)・u_t(t, 0) */
export interface OriginSeries {
  t: number[];
  u: number[];
  ut: number[];
}

/** 格子点のうち x = 0 のもの（区間 [−L/2, L/2) の真ん中） */
export function originIndex(setup: KleinGordonSetup): number {
  const j = Math.round(-setup.grid.xMin / gridSpacing(setup.grid));
  if (Math.abs(setup.grid.xMin + j * gridSpacing(setup.grid)) > 1e-12) throw new Error("x = 0 が格子点にない");
  return j;
}

/** 設定のとおりに tEnd まで計算し、sampleEvery ステップごとに x = 0 の (u, u_t) を記録する */
export function runAtOrigin(setup: KleinGordonSetup, sampleEvery: number): OriginSeries {
  const solver = createSolver(setup);
  const j0 = originIndex(setup);
  const steps = Math.round(setup.tEnd / setup.dt);
  const out: OriginSeries = { t: [], u: [], ut: [] };
  for (let s = sampleEvery; s <= steps; s += sampleEvery) {
    solver.step(sampleEvery);
    const [u, ut] = solver.pointValue(j0);
    out.t.push(solver.t);
    out.u.push(u);
    out.ut.push(ut);
  }
  return out;
}

/** 同じ初期値の線形 Klein–Gordon の解の、指定した時刻での x = 0 の (u, u_t)（FreeKleinGordon で厳密に求める） */
export function linearAtOrigin(setup: KleinGordonSetup, times: readonly number[]): OriginSeries {
  const [u0, u1] = sampleInitialPair(setup.grid, setup.initial);
  const free = new FreeKleinGordon(setup.grid, u0, u1);
  const j0 = originIndex(setup);
  const out: OriginSeries = { t: [], u: [], ut: [] };
  for (const t of times) {
    const [u, ut] = free.pointValue(j0, t);
    out.t.push(t);
    out.u.push(u);
    out.ut.push(ut);
  }
  return out;
}

/** B(t) = √t (u − i u_t) e^{−it} の [実部, 虚部] */
export function amplitudeB(t: number, u: number, ut: number): readonly [number, number] {
  const a = Math.sqrt(t) * u;
  const b = -Math.sqrt(t) * ut;
  const c = Math.cos(t);
  const s = Math.sin(t);
  // (a + ib)(c − is)
  return [a * c + b * s, b * c - a * s];
}

/** |B(t)| の列 */
export function amplitudeAbs(series: OriginSeries): number[] {
  return series.t.map((t, i) => Math.hypot(...amplitudeB(t, series.u[i]!, series.ut[i]!)));
}

/**
 * 位相のずれ arg(B_λ(t) / B₀(t)) の列（隣どうしの差が π を超えないようにつないだもの）。
 * 2 つの時系列は同じ時刻で記録したものにする。
 */
export function phaseShift(nonlinear: OriginSeries, linear: OriginSeries): number[] {
  if (nonlinear.t.length !== linear.t.length) throw new Error("時系列の長さが違う");
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < nonlinear.t.length; i++) {
    const t = nonlinear.t[i]!;
    if (Math.abs(t - linear.t[i]!) > 1e-9) throw new Error("時刻が揃っていない");
    const [p, q] = amplitudeB(t, nonlinear.u[i]!, nonlinear.ut[i]!);
    const [r, s] = amplitudeB(t, linear.u[i]!, linear.ut[i]!);
    // B_λ conj(B₀)
    let phase = Math.atan2(q * r - p * s, p * r + q * s);
    if (i > 0) phase += 2 * Math.PI * Math.round((prev - phase) / (2 * Math.PI));
    out.push(phase);
    prev = phase;
  }
  return out;
}

/** 区間 [tA, tB] で phase を log t の 1 次式で最小 2 乗近似した傾きと切片 */
export function fitLogSlope(t: readonly number[], phase: readonly number[], tA: number, tB: number): { slope: number; intercept: number } {
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  let m = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i]! < tA - 1e-9 || t[i]! > tB + 1e-9) continue;
    const x = Math.log(t[i]!);
    sx += x;
    sy += phase[i]!;
    sxx += x * x;
    sxy += x * phase[i]!;
    m++;
  }
  const slope = (m * sxy - sx * sy) / (m * sxx - sx * sx);
  return { slope, intercept: (sy - slope * sx) / m };
}

/** 区間 [tA, tB] での |B|² の平均 */
export function meanAbs2(t: readonly number[], abs: readonly number[], tA: number, tB: number): number {
  let s = 0;
  let m = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i]! < tA - 1e-9 || t[i]! > tB + 1e-9) continue;
    s += abs[i]! * abs[i]!;
    m++;
  }
  return s / m;
}

/** 理論の傾き d arg(B_λ/B₀) / d log t = −(3λ/8)|B_λ|² */
export function theorySlope(lambda: number, abs2: number): number {
  return (-3 * lambda * abs2) / 8;
}

/** 当てはめの区間（O(1/t) の誤差が小さくなる t ≥ 100 から最後まで） */
export const FIT_FROM = 100;

/** 1 つの λ について、位相のずれ・|B|・当てはめの傾き・理論の傾きをまとめて求める */
export function analyzePhase(setup: KleinGordonSetup, sampleEvery: number) {
  const nonlinear = runAtOrigin(setup, sampleEvery);
  const linear = linearAtOrigin(setup, nonlinear.t);
  const phase = phaseShift(nonlinear, linear);
  const abs = amplitudeAbs(nonlinear);
  const abs2 = meanAbs2(nonlinear.t, abs, FIT_FROM, setup.tEnd);
  const fit = fitLogSlope(nonlinear.t, phase, FIT_FROM, setup.tEnd);
  return { t: nonlinear.t, phase, abs, linearAbs: amplitudeAbs(linear), abs2, fit, theory: theorySlope(setup.lambda, abs2), nonlinear, linear };
}
