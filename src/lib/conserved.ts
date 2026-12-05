import { FFT, wavenumbers } from "../solvers/fft";
import { gridSpacing, type ComplexField, type Grid1D } from "../solvers/grid";
import { nonlinearPower, type SchrodingerEquation } from "../solvers/schrodinger";

/**
 * 質量  M[u] = ∫ |u|² dx。
 * 周期関数の台形則（= 矩形則）で、帯域制限された関数にはスペクトル精度。
 */
export function mass(grid: Grid1D, u: ComplexField): number {
  let s = 0;
  for (let j = 0; j < grid.n; j++) s += u.re[j]! * u.re[j]! + u.im[j]! * u.im[j]!;
  return s * gridSpacing(grid);
}

/**
 * ∫ |u_x|² dx を Parseval の等式で計算する:  (L / n²) Σ_k k² |û_k|²。
 * k² は Nyquist 波数の符号によらないので、微分の符号のあいまいさが入らない。
 */
export function gradientNormSquared(grid: Grid1D, u: ComplexField, fft: FFT = new FFT(grid.n)): number {
  const re = u.re.slice();
  const im = u.im.slice();
  fft.forward(re, im);
  const k = wavenumbers(grid.n, grid.length);
  let s = 0;
  for (let j = 0; j < grid.n; j++) s += k[j]! * k[j]! * (re[j]! * re[j]! + im[j]! * im[j]!);
  return (s * grid.length) / (grid.n * grid.n);
}

/**
 * 運動量  P[u] = Im ∫ ū u_x dx を Parseval の等式で計算する:  (L / n²) Σ_k k |û_k|²。
 * Nyquist 波数の成分は符号が決まらないので、その成分が無視できる（解像度が足りている）ことを前提にする。
 * i u_t + α u_xx + κ|u|²u = 0 の滑らかな解では時間によらない。
 */
export function momentum(grid: Grid1D, u: ComplexField, fft: FFT = new FFT(grid.n)): number {
  const re = u.re.slice();
  const im = u.im.slice();
  fft.forward(re, im);
  const k = wavenumbers(grid.n, grid.length);
  let s = 0;
  for (let j = 0; j < grid.n; j++) s += k[j]! * (re[j]! * re[j]! + im[j]! * im[j]!);
  return (s * grid.length) / (grid.n * grid.n);
}

/**
 * i u_t + α u_xx + κ|u|^{2σ}u = 0 のエネルギー（Hamiltonian）
 *
 *     E[u] = ∫ ( α |u_x|² − κ/(σ+1) |u|^{2σ+2} ) dx.
 *
 * σ = 1（立方）では ∫ ( α |u_x|² − (κ/2) |u|⁴ ) dx。
 * i u_t = δE/δū の形になっていて、滑らかな解では時間によらない。
 */
export function schrodingerEnergy(
  grid: Grid1D,
  u: ComplexField,
  eq: SchrodingerEquation,
  fft: FFT = new FFT(grid.n),
): number {
  const sigma = nonlinearPower(eq);
  let potential = 0;
  for (let j = 0; j < grid.n; j++) {
    const r2 = u.re[j]! * u.re[j]! + u.im[j]! * u.im[j]!;
    potential += sigma === 1 ? r2 * r2 : r2 ** (sigma + 1);
  }
  potential *= gridSpacing(grid);
  return eq.alpha * gradientNormSquared(grid, u, fft) - (eq.kappa / (sigma + 1)) * potential;
}

/**
 * 分散（2 次のモーメント）V[u] = ∫ x² |u|² dx。x は区間 [xMin, xMin + L) の格子点の座標そのもの
 * （周期的に折り返さない）なので、解が区間の端で十分小さいときだけ意味がある。
 * i u_t + α u_xx + κ|u|^{2σ}u = 0 の解では V'(t) = 4α Im ∫ x ū u_x dx（virial 恒等式の 1 段目）。
 */
export function variance(grid: Grid1D, u: ComplexField): number {
  const dx = gridSpacing(grid);
  let s = 0;
  for (let j = 0; j < grid.n; j++) {
    const x = grid.xMin + j * dx;
    s += x * x * (u.re[j]! * u.re[j]! + u.im[j]! * u.im[j]!);
  }
  return s * dx;
}

/** 基準値 ref からの相対的なずれ |q − ref| / |ref|（ref = 0 のときは絶対値） */
export function relativeDrift(q: number, ref: number): number {
  const d = Math.abs(q - ref);
  return ref === 0 ? d : d / Math.abs(ref);
}

/*
 * KdV 方程式 u_t + 6uu_x + u_xxx = 0（u は実数値）の保存量。
 * u_t = ∂_x(δH/δu) の形（δH/δu = −u_xx − 3u²）なので、次の 3 つは滑らかな解で時間によらない。
 */

/** ∫ u dx */
export function kdvIntegral(grid: Grid1D, u: Float64Array): number {
  let s = 0;
  for (let j = 0; j < grid.n; j++) s += u[j]!;
  return s * gridSpacing(grid);
}

/** ∫ u² dx */
export function kdvL2(grid: Grid1D, u: Float64Array): number {
  let s = 0;
  for (let j = 0; j < grid.n; j++) s += u[j]! * u[j]!;
  return s * gridSpacing(grid);
}

/** H[u] = ∫ ( u_x²/2 − u³ ) dx（∫ u_x² は Parseval の等式で計算する） */
export function kdvEnergy(grid: Grid1D, u: Float64Array, fft: FFT = new FFT(grid.n)): number {
  let cubic = 0;
  for (let j = 0; j < grid.n; j++) cubic += u[j]! ** 3;
  cubic *= gridSpacing(grid);
  const grad = gradientNormSquared(grid, { re: u, im: new Float64Array(grid.n) }, fft);
  return grad / 2 - cubic;
}

/**
 * sine-Gordon 方程式 u_tt − u_xx + sin u = 0 のエネルギー
 *
 *     E[u, u_t] = ∫ ( u_t²/2 + u_x²/2 + 1 − cos u ) dx.
 *
 * u は端から端まで 2π·winding だけ増えるもの（src/solvers/sineGordon.ts）。ramp = 2π·winding·(x − xMin)/L を引いた
 * w = u − ramp は周期関数で、u_x = w_x + 2π·winding/L、∫ w_x dx = 0 から
 * ∫ u_x² dx = ∫ w_x² dx + (2π·winding)²/L（∫ w_x² は Parseval の等式で計算する）。
 */
export function sineGordonEnergy(
  grid: Grid1D,
  u: Float64Array,
  ut: Float64Array,
  winding = 0,
  fft: FFT = new FFT(grid.n),
): number {
  const dx = gridSpacing(grid);
  const slope = (2 * Math.PI * winding) / grid.length;
  const w = new Float64Array(grid.n);
  let local = 0;
  for (let j = 0; j < grid.n; j++) {
    const x = grid.xMin + j * dx;
    w[j] = u[j]! - slope * (x - grid.xMin);
    local += ut[j]! * ut[j]! / 2 + 1 - Math.cos(u[j]!);
  }
  local *= dx;
  const grad = gradientNormSquared(grid, { re: w, im: new Float64Array(grid.n) }, fft) + slope * slope * grid.length;
  return local + grad / 2;
}

/**
 * 立方の非線形 Klein–Gordon 方程式 u_tt − u_xx + u = λu³ のエネルギー
 *
 *     E[u, u_t] = ∫ ( u_t²/2 + u_x²/2 + u²/2 − λu⁴/4 ) dx
 *
 * （src/solvers/kleinGordon.ts の CubicKleinGordon。u は周期関数。∫ u_x² は Parseval の等式で計算する）。
 */
export function kleinGordonEnergy(
  grid: Grid1D,
  u: Float64Array,
  ut: Float64Array,
  lambda: number,
  fft: FFT = new FFT(grid.n),
): number {
  let local = 0;
  for (let j = 0; j < grid.n; j++) {
    const uj = u[j]!;
    const u2 = uj * uj;
    local += ut[j]! * ut[j]! / 2 + u2 / 2 - (lambda * u2 * u2) / 4;
  }
  local *= gridSpacing(grid);
  const grad = gradientNormSquared(grid, { re: u, im: new Float64Array(grid.n) }, fft);
  return local + grad / 2;
}
