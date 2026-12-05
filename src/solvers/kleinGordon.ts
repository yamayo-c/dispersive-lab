import { FFT, wavenumbers } from "./fft";
import type { ComplexField, Grid1D } from "./grid";

/** 線形 Klein–Gordon の流れ L(h) の、波数ごとの係数 */
interface FlowCoefficients {
  cos: Float64Array;
  sinOverOmega: Float64Array;
  omegaSin: Float64Array;
}

/**
 * 非線形 Klein–Gordon 型の方程式
 *
 *     u_tt − u_xx + u = F(u),   u は実数値、x ∈ [xMin, xMin + L)
 *
 * を Fourier スペクトル法 + 分割法で解く共通部分。状態は (w, v = w_t) の 2 本の実配列で、w は周期関数
 * （sine-Gordon のキンクのように u が周期関数でないときは、派生クラスが u から直線を引いたものを w にする）。
 *
 * 分割: u_tt = (u_xx − u) + F(u)。
 * - L(h): 線形 Klein–Gordon u_tt = u_xx − u を Fourier 空間で厳密に進める。ω_k = √(1 + k²) として
 *       û ← cos(ω_k h) û + (sin(ω_k h)/ω_k) v̂,   v̂ ← −ω_k sin(ω_k h) û + cos(ω_k h) v̂。
 * - N(h): v ← v + h F(u)（各点。u は変えない）。派生クラスが kick として書く。
 * - Strang S(h) = N(h/2) ∘ L(h) ∘ N(h/2) は 2 次。これを Yoshida の係数
 *       c₁ = 1/(2 − 2^{1/3}),  c₀ = −2^{1/3} c₁
 *   で S(c₁h) ∘ S(c₀h) ∘ S(c₁h) と合成して 4 次にする（Yoshida の 4 次の合成）。
 *   L も N も Hamilton 系の厳密な流れなので、合成もシンプレクティックで、エネルギーのずれは長時間でも有界にとどまる。
 */
export abstract class KleinGordonSplitStep {
  readonly grid: Grid1D;
  readonly dt: number;
  /** 現在の時刻 */
  t = 0;

  private readonly fft: FFT;
  /** 周期関数の部分 w（u そのもの、または u から直線を引いたもの） */
  protected readonly w: Float64Array;
  /** v = u_t */
  protected readonly v: Float64Array;
  /** Yoshida の 2 種類の刻み c₁h, c₀h での L の係数 */
  private readonly linear: readonly [FlowCoefficients, FlowCoefficients];
  /** N の刻み: c₁h/2, (c₁ + c₀)h/2, (c₀ + c₁)h/2, c₁h/2 */
  private readonly kickHalf1: number;
  private readonly kickMid: number;
  // 作業用
  private readonly zRe: Float64Array;
  private readonly zIm: Float64Array;

  constructor(grid: Grid1D, dt: number) {
    if (!(dt > 0)) throw new Error(`時間刻みは正にする: dt = ${dt}`);
    this.grid = grid;
    this.dt = dt;
    const n = grid.n;
    this.fft = new FFT(n);
    this.w = new Float64Array(n);
    this.v = new Float64Array(n);
    this.zRe = new Float64Array(n);
    this.zIm = new Float64Array(n);

    const c1 = 1 / (2 - Math.cbrt(2));
    const c0 = -Math.cbrt(2) * c1;
    const k = wavenumbers(n, grid.length);
    const coefficients = (h: number): FlowCoefficients => {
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
    };
    this.linear = [coefficients(c1 * dt), coefficients(c0 * dt)];
    this.kickHalf1 = (c1 * dt) / 2;
    this.kickMid = ((c1 + c0) * dt) / 2;
  }

  /** 現在の u_t の複製 */
  velocity(): Float64Array {
    return this.v.slice();
  }

  /** 現在の u の複製 */
  abstract values(): Float64Array;

  /** 現在の解を複素数の場として返す（実部 = u、虚部 = 0）。ほかの solver と同じ形で扱うため */
  snapshot(): ComplexField {
    return { re: this.values(), im: new Float64Array(this.grid.n) };
  }

  /** dt で nSteps ステップ進める */
  step(nSteps = 1): void {
    if (!Number.isInteger(nSteps) || nSteps < 0) throw new Error(`ステップ数は 0 以上の整数にする: ${nSteps}`);
    const [l1, l0] = this.linear;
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

  /** N(h): v ← v + h F(u)（各点。w は変えない） */
  protected abstract kick(h: number): void;

  /**
   * L(h): 線形 Klein–Gordon の厳密な流れ。w と v は実数なので、z = w + iv を 1 回の FFT で変換し、
   * ẑ_k と conj(ẑ_{−k}) から ŵ_k = (ẑ_k + conj ẑ_{−k})/2、v̂_k = (ẑ_k − conj ẑ_{−k})/(2i) を取り出す。
   */
  private flow(c: FlowCoefficients): void {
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

/**
 * 立方の非線形 Klein–Gordon 方程式
 *
 *     u_tt − u_xx + u = λ u³,   u は実数値、x ∈ [xMin, xMin + L) の周期境界
 *
 * を KleinGordonSplitStep の分割法（4 次）で解く。N(h) は v ← v + h λ u³。
 * λ > 0 は復元力 u − λu³ が振幅とともに弱まる側、λ < 0 は強まる側、λ = 0 は線形 Klein–Gordon（L だけで厳密）。
 */
export class CubicKleinGordon extends KleinGordonSplitStep {
  readonly lambda: number;

  constructor(grid: Grid1D, dt: number, lambda: number) {
    super(grid, dt);
    if (!Number.isFinite(lambda)) throw new Error(`λ は有限の数にする: ${lambda}`);
    this.lambda = lambda;
  }

  /** 解を (u, u_t) に置き換え、時刻を t にする */
  setState(u: Float64Array, ut: Float64Array, t = 0): void {
    const n = this.grid.n;
    if (u.length !== n || ut.length !== n) throw new Error(`配列の長さが格子点数 ${n} と一致しない`);
    this.w.set(u);
    this.v.set(ut);
    this.t = t;
  }

  values(): Float64Array {
    return this.w.slice();
  }

  /** 格子点 j での (u, u_t) */
  pointValue(j: number): readonly [number, number] {
    return [this.w[j]!, this.v[j]!];
  }

  /** N(h): v ← v + h λ u³ */
  protected kick(h: number): void {
    const { w, v } = this;
    const c = h * this.lambda;
    if (c === 0) return;
    for (let j = 0; j < this.grid.n; j++) {
      const u = w[j]!;
      v[j] = v[j]! + c * u * u * u;
    }
  }
}

/**
 * 線形 Klein–Gordon 方程式 u_tt − u_xx + u = 0 の、初期値 (u₀, u₁) からの解を Fourier 乗数で厳密に求める
 * （周期境界。波数 k ごとに ω_k = √(1 + k²) の単振動）:
 *
 *     û(k, t) = cos(ω_k t) û₀(k) + (sin(ω_k t)/ω_k) û₁(k).
 *
 * 時間の刻みによらず、任意の時刻の値を返す。非線形の解と同じ初期値の「線形の解」を比べるために使う。
 */
export class FreeKleinGordon {
  readonly grid: Grid1D;
  private readonly fft: FFT;
  private readonly omega: Float64Array;
  private readonly u0Re: Float64Array;
  private readonly u0Im: Float64Array;
  private readonly u1Re: Float64Array;
  private readonly u1Im: Float64Array;

  constructor(grid: Grid1D, u0: Float64Array, u1: Float64Array) {
    const n = grid.n;
    if (u0.length !== n || u1.length !== n) throw new Error(`配列の長さが格子点数 ${n} と一致しない`);
    this.grid = grid;
    this.fft = new FFT(n);
    const k = wavenumbers(n, grid.length);
    this.omega = k.map((kj) => Math.sqrt(1 + kj * kj));
    this.u0Re = u0.slice();
    this.u0Im = new Float64Array(n);
    this.fft.forward(this.u0Re, this.u0Im);
    this.u1Re = u1.slice();
    this.u1Im = new Float64Array(n);
    this.fft.forward(this.u1Re, this.u1Im);
  }

  /** 時刻 t の u（格子点の値） */
  values(t: number): Float64Array {
    const n = this.grid.n;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      const om = this.omega[j]!;
      const c = Math.cos(om * t);
      const s = Math.sin(om * t) / om;
      re[j] = c * this.u0Re[j]! + s * this.u1Re[j]!;
      im[j] = c * this.u0Im[j]! + s * this.u1Im[j]!;
    }
    this.fft.inverse(re, im);
    return re;
  }

  /** 時刻 t の格子点 j での (u, u_t)。1 点だけなら FFT を使わずに和を取る（O(n)） */
  pointValue(j: number, t: number): readonly [number, number] {
    const n = this.grid.n;
    let u = 0;
    let ut = 0;
    for (let m = 0; m < n; m++) {
      const om = this.omega[m]!;
      const c = Math.cos(om * t);
      const s = Math.sin(om * t);
      // û(t) と û_t(t) の Fourier 係数
      const aRe = c * this.u0Re[m]! + (s / om) * this.u1Re[m]!;
      const aIm = c * this.u0Im[m]! + (s / om) * this.u1Im[m]!;
      const bRe = -om * s * this.u0Re[m]! + c * this.u1Re[m]!;
      const bIm = -om * s * this.u0Im[m]! + c * this.u1Im[m]!;
      // e^{2πi jm/n} を掛けた実部（u は実数なので虚部の和は 0）
      const th = (2 * Math.PI * ((j * m) % n)) / n;
      const er = Math.cos(th);
      const ei = Math.sin(th);
      u += aRe * er - aIm * ei;
      ut += bRe * er - bIm * ei;
    }
    return [u / n, ut / n];
  }
}
