import { FFT, wavenumbers } from "./fft";
import { gridPoints, type ComplexField, type Grid1D } from "./grid";

/**
 * sine-Gordon 方程式
 *
 *     u_tt − u_xx + sin u = 0,   u は実数値、x ∈ [xMin, xMin + L)
 *
 * を Fourier スペクトル法 + 分割法で解く。状態は (u, v = u_t) の 2 本の実配列。
 *
 * 分割: u_tt = (u_xx − u) + (u − sin u)。
 * - L(h): 線形 Klein–Gordon u_tt = u_xx − u を Fourier 空間で厳密に進める。ω_k = √(1 + k²) として
 *       û ← cos(ω_k h) û + (sin(ω_k h)/ω_k) v̂,   v̂ ← −ω_k sin(ω_k h) û + cos(ω_k h) v̂。
 * - N(h): v ← v + h (u − sin u)（各点。u は変えない）。
 * - Strang S(h) = N(h/2) ∘ L(h) ∘ N(h/2) は 2 次。これを Yoshida の係数
 *       c₁ = 1/(2 − 2^{1/3}),  c₀ = −2^{1/3} c₁
 *   で S(c₁h) ∘ S(c₀h) ∘ S(c₁h) と合成して 4 次にする（Yoshida の 4 次の合成）。
 *   L も N も Hamilton 系の厳密な流れなので、合成もシンプレクティックで、エネルギーのずれは長時間でも有界にとどまる。
 *
 * 位相的な電荷（巻き数）: u(xMin + L) − u(xMin) = 2π·winding の解（キンク）は周期関数ではないので、
 * ramp(x) = 2π·winding·(x − xMin)/L を引いた w = u − ramp を周期関数として持つ。ramp_xx = 0 なので
 * L は w にそのまま作用させ（w_tt = w_xx − w）、N を v ← v + h (w − sin(w + ramp)) にすると、
 * 合わせて u_tt = u_xx − sin u になる。sin が 2π 周期なので、端でも滑らか。
 */
export class SineGordonSolver {
  readonly grid: Grid1D;
  readonly dt: number;
  /** 区間の端から端までの u の増え方 ÷ 2π */
  readonly winding: number;
  /** 現在の時刻 */
  t = 0;

  private readonly fft: FFT;
  /** ramp(x_j) = 2π·winding·(x_j − xMin)/L */
  private readonly ramp: Float64Array;
  /** w = u − ramp（周期関数） */
  private readonly w: Float64Array;
  /** v = u_t */
  private readonly v: Float64Array;
  /** Yoshida の 2 種類の刻み c₁h, c₀h での L の係数 */
  private readonly linear: { cos: Float64Array; sinOverOmega: Float64Array; omegaSin: Float64Array }[];
  /** N の刻み: c₁h/2, (c₁ + c₀)h/2, (c₀ + c₁)h/2, c₁h/2 */
  private readonly kickHalf1: number;
  private readonly kickMid: number;
  // 作業用
  private readonly zRe: Float64Array;
  private readonly zIm: Float64Array;

  constructor(grid: Grid1D, dt: number, winding = 0) {
    if (!(dt > 0)) throw new Error(`時間刻みは正にする: dt = ${dt}`);
    if (!Number.isInteger(winding)) throw new Error(`巻き数は整数にする: ${winding}`);
    this.grid = grid;
    this.dt = dt;
    this.winding = winding;
    const n = grid.n;
    this.fft = new FFT(n);
    const x = gridPoints(grid);
    this.ramp = x.map((xi) => (2 * Math.PI * winding * (xi - grid.xMin)) / grid.length);
    this.w = new Float64Array(n);
    this.v = new Float64Array(n);
    this.zRe = new Float64Array(n);
    this.zIm = new Float64Array(n);

    const c1 = 1 / (2 - Math.cbrt(2));
    const c0 = -Math.cbrt(2) * c1;
    const k = wavenumbers(n, grid.length);
    this.linear = [c1 * dt, c0 * dt].map((h) => {
      const cos = new Float64Array(n);
      const sinOverOmega = new Float64Array(n);
      const omegaSin = new Float64Array(n);
      for (let j = 0; j < n; j++) {
        const om = Math.sqrt(1 + k[j]! * k[j]!);
        cos[j] = Math.cos(om * h);
        sinOverOmega[j] = Math.sin(om * h) / om;
        omegaSin[j] = om * Math.sin(om * h);
      }
      return { cos, sinOverOmega, omegaSin };
    });
    this.kickHalf1 = (c1 * dt) / 2;
    this.kickMid = ((c1 + c0) * dt) / 2;
  }

  /** 解を (u, u_t) に置き換え、時刻を t にする。u は端から端まで 2π·winding だけ増えるもの */
  setState(u: Float64Array, ut: Float64Array, t = 0): void {
    const n = this.grid.n;
    if (u.length !== n || ut.length !== n) throw new Error(`配列の長さが格子点数 ${n} と一致しない`);
    for (let j = 0; j < n; j++) this.w[j] = u[j]! - this.ramp[j]!;
    this.v.set(ut);
    this.t = t;
  }

  /** 現在の u の複製 */
  values(): Float64Array {
    return this.w.map((wj, j) => wj + this.ramp[j]!);
  }

  /** 現在の u_t の複製 */
  velocity(): Float64Array {
    return this.v.slice();
  }

  /** 現在の解を複素数の場として返す（実部 = u、虚部 = 0）。ほかの solver と同じ形で扱うため */
  snapshot(): ComplexField {
    return { re: this.values(), im: new Float64Array(this.grid.n) };
  }

  /** dt で nSteps ステップ進める */
  step(nSteps = 1): void {
    if (!Number.isInteger(nSteps) || nSteps < 0) throw new Error(`ステップ数は 0 以上の整数にする: ${nSteps}`);
    const [l1, l0] = this.linear as [SineGordonSolver["linear"][0], SineGordonSolver["linear"][0]];
    for (let s = 0; s < nSteps; s++) {
      // S(c₁h) S(c₀h) S(c₁h) を、隣り合う N をまとめて書いたもの（N(a) N(b) = N(a + b)）
      this.kick(this.kickHalf1);
      this.flow(l1);
      this.kick(this.kickMid);
      this.flow(l0);
      this.kick(this.kickMid);
      this.flow(l1);
      this.kick(this.kickHalf1);
    }
    this.t += nSteps * this.dt;
  }

  /** N(h): v ← v + h (u − sin u)、u = w + ramp */
  private kick(h: number): void {
    const { w, v, ramp } = this;
    for (let j = 0; j < this.grid.n; j++) {
      const wj = w[j]!;
      v[j] = v[j]! + h * (wj - Math.sin(wj + ramp[j]!));
    }
  }

  /**
   * L(h): 線形 Klein–Gordon の厳密な流れ。w と v は実数なので、z = w + iv を 1 回の FFT で変換し、
   * ẑ_k と conj(ẑ_{−k}) から ŵ_k = (ẑ_k + conj ẑ_{−k})/2、v̂_k = (ẑ_k − conj ẑ_{−k})/(2i) を取り出す。
   */
  private flow(c: SineGordonSolver["linear"][0]): void {
    const { w, v, zRe, zIm } = this;
    const n = this.grid.n;
    zRe.set(w);
    zIm.set(v);
    this.fft.forward(zRe, zIm);
    // j と n − j の組ごとに更新する（j = 0 と j = n/2 は自分自身と組になる）
    for (let j = 0; j <= n / 2; j++) {
      const m = (n - j) % n;
      const aRe = zRe[j]!;
      const aIm = zIm[j]!;
      const bRe = zRe[m]!;
      const bIm = zIm[m]!;
      // ŵ_j = (a + conj b)/2,  v̂_j = (a − conj b)/(2i)
      const wjRe = (aRe + bRe) / 2;
      const wjIm = (aIm - bIm) / 2;
      const vjRe = (aIm + bIm) / 2;
      const vjIm = -(aRe - bRe) / 2;
      const co = c.cos[j]!;
      const so = c.sinOverOmega[j]!;
      const os = c.omegaSin[j]!;
      const nwRe = co * wjRe + so * vjRe;
      const nwIm = co * wjIm + so * vjIm;
      const nvRe = -os * wjRe + co * vjRe;
      const nvIm = -os * wjIm + co * vjIm;
      // ẑ_j = ŵ_j + i v̂_j、ẑ_{−j} = conj(ŵ_j) + i conj(v̂_j)（ŵ_{−j} = conj ŵ_j、ω は k について偶）
      zRe[j] = nwRe - nvIm;
      zIm[j] = nwIm + nvRe;
      if (m !== j) {
        zRe[m] = nwRe + nvIm;
        zIm[m] = -nwIm + nvRe;
      }
    }
    this.fft.inverse(zRe, zIm);
    w.set(zRe);
    v.set(zIm);
  }
}
