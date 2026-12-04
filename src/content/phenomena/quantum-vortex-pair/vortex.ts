import type { CubicNLS2D } from "../../../solvers/nls2d";
import { gridPoints, gridSpacing } from "../../../solvers/grid";

/**
 * 2 次元の defocusing NLS  i u_t + Δu − |u|²u = 0（α = 1、κ = −1）の量子渦のための部品。
 *
 * - 渦の振幅 f(r): u = f(r) e^{±iθ} e^{−it} を代入して得る  f'' + f'/r − f/r² + f(1 − f²) = 0、f(0) = 0、f(∞) = 1。
 * - 周期の正方形の上の渦の位相: Jacobi のテータ関数 ϑ₁ を使った調和関数（周期的で、各渦のまわりで ±2π 回る）。
 * - 渦の位置の追跡: 格子の正方形（plaquette）の 4 隅の位相差の和で巻き数を数え、その中で u の双線形補間の零点を求める。
 *
 * どれも見た目ではなく計算の一部なので、ページのフォルダに置く（src/lib・src/solvers を変えると事前計算のハッシュが変わる）。
 */

/** 渦の振幅の表の範囲と刻み */
const PROFILE_R = 40;
const PROFILE_M = 4000;

export interface VortexProfile {
  /** f(r)（r ≥ 0） */
  value: (r: number) => number;
  /** f'(0) */
  slope0: number;
  /** Newton 法の最後の残差の最大値 */
  residual: number;
}

/**
 * 渦の振幅 f を、[0, 40] を 4000 区間に分けた 2 次の差分と Newton 法（三重対角）で求める。
 * 境界は f(0) = 0 と、遠方の展開 f ≈ 1 − 1/(2r²) から f(40) = 1 − 1/3200。
 * 表の間は線形補間（刻み 0.01 で誤差 1e-5 程度）、r > 40 は 1 − 1/(2r²)。
 */
export function vortexProfile(): VortexProfile {
  const M = PROFILE_M;
  const h = PROFILE_R / M;
  const f = new Float64Array(M + 1);
  for (let i = 0; i <= M; i++) {
    const r = i * h;
    f[i] = r / Math.sqrt(r * r + 2);
  }
  f[0] = 0;
  f[M] = 1 - 1 / (2 * PROFILE_R * PROFILE_R);
  const a = new Float64Array(M);
  const b = new Float64Array(M);
  const c = new Float64Array(M);
  const rhs = new Float64Array(M);
  let residual = Infinity;
  for (let it = 0; it < 50; it++) {
    residual = 0;
    for (let i = 1; i < M; i++) {
      const r = i * h;
      const fi = f[i]!;
      const F = (f[i + 1]! - 2 * fi + f[i - 1]!) / (h * h) + (f[i + 1]! - f[i - 1]!) / (2 * r * h) - fi / (r * r) + fi - fi * fi * fi;
      residual = Math.max(residual, Math.abs(F));
      a[i] = 1 / (h * h) - 1 / (2 * r * h);
      b[i] = -2 / (h * h) - 1 / (r * r) + 1 - 3 * fi * fi;
      c[i] = 1 / (h * h) + 1 / (2 * r * h);
      rhs[i] = -F;
    }
    if (residual < 1e-11) break;
    // Thomas 法（境界の値は固定なので、増分の境界は 0）
    for (let i = 2; i < M; i++) {
      const w = a[i]! / b[i - 1]!;
      b[i] = b[i]! - w * c[i - 1]!;
      rhs[i] = rhs[i]! - w * rhs[i - 1]!;
    }
    let next = 0;
    for (let i = M - 1; i >= 1; i--) {
      const d = (rhs[i]! - c[i]! * next) / b[i]!;
      f[i] = f[i]! + d;
      next = d;
    }
  }
  if (!(residual < 1e-8)) throw new Error(`渦の振幅の Newton 法が収束しない（残差 ${residual}）`);
  const value = (r: number): number => {
    const x = Math.abs(r);
    if (x >= PROFILE_R) return 1 - 1 / (2 * x * x);
    const s = x / h;
    const i = Math.min(M - 1, Math.floor(s));
    const t = s - i;
    return f[i]! * (1 - t) + f[i + 1]! * t;
  };
  // f'(0): f ≈ a r + c r³ + … なので、f(h)/h と f(2h)/(2h) の Richardson 外挿で r² の項を消す
  const slope0 = (8 * f[1]! - f[2]!) / (6 * h);
  return { value, slope0, residual };
}

/** q = e^{−π}（正方形の周期格子） */
const Q = Math.exp(-Math.PI);
const THETA_TERMS = 12;
const THETA_COEF = Array.from({ length: THETA_TERMS }, (_, n) => 2 * (n % 2 === 0 ? 1 : -1) * Math.pow(Q, (n + 0.5) * (n + 0.5)));

/** Jacobi のテータ関数 ϑ₁(w) = 2 Σ_{n≥0} (−1)ⁿ q^{(n+½)²} sin((2n+1)w)（q = e^{−π}）を複素数 w = a + ib で [Re, Im] */
export function theta1(a: number, b: number): [number, number] {
  let re = 0;
  let im = 0;
  for (let n = 0; n < THETA_TERMS; n++) {
    const k = 2 * n + 1;
    const c = THETA_COEF[n]!;
    re += c * Math.sin(k * a) * Math.cosh(k * b);
    im += c * Math.cos(k * a) * Math.sinh(k * b);
  }
  return [re, im];
}

/** ϑ₁'(w) を [Re, Im] */
export function theta1Prime(a: number, b: number): [number, number] {
  let re = 0;
  let im = 0;
  for (let n = 0; n < THETA_TERMS; n++) {
    const k = 2 * n + 1;
    const c = THETA_COEF[n]! * k;
    // cos(a + ib) = cos a cosh b − i sin a sinh b
    re += c * Math.cos(k * a) * Math.cosh(k * b);
    im -= c * Math.sin(k * a) * Math.sinh(k * b);
  }
  return [re, im];
}

/** 渦: 位置 (x, y) と巻き数 s（±1） */
export interface Vortex {
  x: number;
  y: number;
  s: number;
}

/**
 * 周期 L の正方形の上で、渦の集まり（巻き数の和は 0）の位相
 *
 *     Θ(x, y) = Σ_j s_j arg ϑ₁(π(z − z_j)/L) − (2π/L²) (Σ_j s_j x_j) y,   z = x + iy.
 *
 * ϑ₁(w + π) = −ϑ₁(w) から x 方向には周期的。ϑ₁(w + iπ) = −q⁻¹ e^{−2iw} ϑ₁(w) から y を L 進めると
 * 第 1 項は 2π(Σ s_j x_j)/L だけずれるので、第 2 項で打ち消す。値は (−π, π] に丸めない（和のまま返す）ので、使う側で e^{iΘ} にする。
 */
export function torusPhase(vortices: readonly Vortex[], L: number, x: number, y: number): number {
  let sum = 0;
  let moment = 0;
  for (const v of vortices) {
    const [re, im] = theta1((Math.PI * (x - v.x)) / L, (Math.PI * (y - v.y)) / L);
    sum += v.s * Math.atan2(im, re);
    moment += v.s * v.x;
  }
  return sum - (2 * Math.PI * moment * y) / L / L;
}

/** 周期 L で折り返した差（−L/2 ≤ 差 < L/2） */
export function wrap(d: number, L: number): number {
  return d - L * Math.floor(d / L + 0.5);
}

/** 初期値 u₀ = Π_j f(|z − z_j|) · e^{iΘ}（距離は周期で折り返した最短のもの） */
export function vortexInitial(profile: VortexProfile, vortices: readonly Vortex[], L: number): (x: number, y: number) => [number, number] {
  return (x, y) => {
    let amp = 1;
    for (const v of vortices) amp *= profile.value(Math.hypot(wrap(x - v.x, L), wrap(y - v.y, L)));
    const th = torusPhase(vortices, L, x, y);
    return [amp * Math.cos(th), amp * Math.sin(th)];
  };
}

/**
 * 点渦の対（+1 が上、−1 が下、間隔 d。並進は +x 方向）の、周期 L の正方形での速さ。
 * +1 の渦の位置での流れ v = 2∇S のうち、相手（−1）の作る分  v = −2∇ arg ϑ₁(π(z − z₋)/L) を z = z₊ で評価する
 * （自分自身の像の寄与は ϑ₁ が奇関数なので 0。この配置では第 2 項（Σ s_j x_j = 0）も無い）。
 * 解析関数 g の Im の勾配は (Im g', Re g') なので、v = −2 (Im G, Re G)、G = (π/L) ϑ₁'(w)/ϑ₁(w)、w = iπd/L。
 * L → ∞ で 2/d（無限平面の点渦の対）。
 */
export function pairSpeedTorus(d: number, L: number): number {
  const b = (Math.PI * d) / L;
  const [tr, ti] = theta1(0, b);
  const [pr, pi] = theta1Prime(0, b);
  const den = tr * tr + ti * ti;
  // G = (π/L) (pr + i pi)/(tr + i ti)
  const gIm = ((Math.PI / L) * (pi * tr - pr * ti)) / den;
  return -2 * gIm;
}

/**
 * 2 次元の場（solver が持つ n × n の配列）から、渦の位置を探す。
 * 各 plaquette（(ix, iy) から反時計回りに 4 隅。周期で折り返す）で、隣どうしの位相差を (−π, π] に丸めて足し、
 * ±2π なら巻き数 ±1 の渦がある。位置は、その中で u の双線形補間 = 0 を Newton 法で解いた点。
 */
export function findVortices(solver: CubicNLS2D): Vortex[] {
  const n = solver.n;
  const { re, im } = solver;
  const x = gridPoints(solver.grid);
  const h = gridSpacing(solver.grid);
  const arg = new Float64Array(n * n);
  for (let j = 0; j < n * n; j++) arg[j] = Math.atan2(im[j]!, re[j]!);
  const dphi = (a: number, b: number): number => {
    let d = b - a;
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d <= -Math.PI) d += 2 * Math.PI;
    return d;
  };
  const out: Vortex[] = [];
  for (let iy = 0; iy < n; iy++) {
    const iy1 = (iy + 1) % n;
    for (let ix = 0; ix < n; ix++) {
      const ix1 = (ix + 1) % n;
      const j00 = iy * n + ix;
      const j10 = iy * n + ix1;
      const j11 = iy1 * n + ix1;
      const j01 = iy1 * n + ix;
      const w = dphi(arg[j00]!, arg[j10]!) + dphi(arg[j10]!, arg[j11]!) + dphi(arg[j11]!, arg[j01]!) + dphi(arg[j01]!, arg[j00]!);
      const s = Math.round(w / (2 * Math.PI));
      if (s === 0) continue;
      const [sx, sy] = bilinearZero(re[j00]!, im[j00]!, re[j10]!, im[j10]!, re[j01]!, im[j01]!, re[j11]!, im[j11]!);
      out.push({ x: x[ix]! + sx * h, y: x[iy]! + sy * h, s });
    }
  }
  return out;
}

/** 単位正方形の上の双線形補間 u(s, t) = u00(1−s)(1−t) + u10 s(1−t) + u01(1−s)t + u11 st の零点（Newton 法。中心から始め、[0, 1]² に収める） */
function bilinearZero(
  ar: number, ai: number, br: number, bi: number, cr: number, ci: number, dr: number, di: number,
): [number, number] {
  // u = a + (b − a)s + (c − a)t + (a − b − c + d)st
  const pr = br - ar, pi = bi - ai;
  const qr = cr - ar, qi = ci - ai;
  const rr = ar - br - cr + dr, ri = ai - bi - ci + di;
  let s = 0.5;
  let t = 0.5;
  for (let it = 0; it < 30; it++) {
    const ur = ar + pr * s + qr * t + rr * s * t;
    const ui = ai + pi * s + qi * t + ri * s * t;
    const us_r = pr + rr * t, us_i = pi + ri * t;
    const ut_r = qr + rr * s, ut_i = qi + ri * s;
    const det = us_r * ut_i - ut_r * us_i;
    if (det === 0) break;
    const ds = (ur * ut_i - ut_r * ui) / det;
    const dt = (us_r * ui - ur * us_i) / det;
    s -= ds;
    t -= dt;
    if (Math.abs(ds) + Math.abs(dt) < 1e-14) break;
  }
  return [Math.min(1, Math.max(0, s)), Math.min(1, Math.max(0, t))];
}
