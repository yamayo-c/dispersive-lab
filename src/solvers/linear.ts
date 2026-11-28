import { FFT, wavenumbers } from "./fft";
import type { ComplexField, Grid1D } from "./grid";

/**
 * 分散関係 ω(k) をもつ線形の方程式を、Fourier 乗数で厳密に解く propagator。
 *
 * 平面波 e^{i(kx − ωt)} が解になる線形の方程式（定数係数・時間について 1 階の形）
 *
 *     u_t = −i ω(D) u,   D = −i ∂_x（Fourier 空間では k を掛ける）
 *
 * の解は、各 Fourier 係数を回すだけで書ける:  û_k(t) = e^{−iω(k)(t − t₀)} û_k(t₀)。
 * 例:
 *   - ω(k) = αk²:      i u_t + α u_xx = 0（線形 Schrödinger）
 *   - ω(k) = −k³:      u_t + u_xxx = 0（Airy。線形化した KdV）
 *   - ω(k) = c k:      u_t + c u_x = 0（移流。分散なし）
 *   - ω(k) = √(m² + k²): i u_t = (m² − ∂_x²)^{1/2} u（Klein–Gordon u_tt − u_xx + m²u = 0 の正の振動数の枝。
 *                      その実部は Klein–Gordon 方程式の実数の解になる）
 *
 * 時刻を進めるたびに、初期値の Fourier 係数から直接その時刻の解を作るので、ステップを重ねても誤差は溜まらない。
 * 時間方向の誤差は無く、残るのは空間の打ち切りと FFT の丸め誤差だけ。ω が実数なら |û_k| が保たれるので、
 * 質量 ∫|u|² は丸め誤差の範囲で保存される。
 *
 * 周期 L の区間では波数は k = 2πm/L（m は整数）。Nyquist 波数（m = −n/2）の成分は符号が決まらないので、
 * その成分が無視できる（解像度が足りている）ことを前提にする。
 */
export class LinearDispersive {
  readonly grid: Grid1D;
  readonly omega: (k: number) => number;
  readonly dt: number;
  /** 現在の時刻 */
  t = 0;

  private readonly fft: FFT;
  private readonly k: Float64Array;
  /** 各波数の ω(k) */
  private readonly w: Float64Array;
  /** setState で入れた解の Fourier 係数 */
  private readonly hatRe: Float64Array;
  private readonly hatIm: Float64Array;
  /** setState で入れたときの時刻 */
  private t0 = 0;
  /** setState からのステップ数（時刻を t0 + steps·dt で持ち、足し算の丸め誤差を溜めない） */
  private steps = 0;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(grid: Grid1D, omega: (k: number) => number, dt: number) {
    if (!(dt > 0)) throw new Error(`時間刻みは正にする: dt = ${dt}`);
    this.grid = grid;
    this.omega = omega;
    this.dt = dt;
    this.fft = new FFT(grid.n);
    this.k = wavenumbers(grid.n, grid.length);
    this.w = this.k.map((k) => omega(k));
    for (const [j, v] of this.w.entries()) {
      if (!Number.isFinite(v)) throw new Error(`ω(k) が有限でない: k = ${this.k[j]}, ω = ${v}`);
    }
    this.hatRe = new Float64Array(grid.n);
    this.hatIm = new Float64Array(grid.n);
    this.re = new Float64Array(grid.n);
    this.im = new Float64Array(grid.n);
  }

  /** 解を u に置き換え、時刻を t にする */
  setState(u: ComplexField, t = 0): void {
    this.hatRe.set(u.re);
    this.hatIm.set(u.im);
    this.fft.forward(this.hatRe, this.hatIm);
    this.re.set(u.re);
    this.im.set(u.im);
    this.t0 = t;
    this.steps = 0;
    this.t = t;
  }

  /** 現在の解の複製 */
  snapshot(): ComplexField {
    return { re: this.re.slice(), im: this.im.slice() };
  }

  /** dt で nSteps ステップ進める（中身は時刻 t の解を初期値から直接作るだけ） */
  step(nSteps = 1): void {
    if (!Number.isInteger(nSteps) || nSteps < 0) throw new Error(`ステップ数は 0 以上の整数にする: ${nSteps}`);
    if (nSteps === 0) return;
    this.steps += nSteps;
    const s = this.steps * this.dt;
    this.t = this.t0 + s;
    const { re, im, hatRe, hatIm, w } = this;
    for (let j = 0; j < re.length; j++) {
      const phase = -w[j]! * s;
      const c = Math.cos(phase);
      const sn = Math.sin(phase);
      const a = hatRe[j]!;
      const b = hatIm[j]!;
      re[j] = a * c - b * sn;
      im[j] = a * sn + b * c;
    }
    this.fft.inverse(re, im);
  }
}
