import { FFT, wavenumbers } from "./fft";
import { gridPoints, gridSpacing, type ComplexField, type Grid1D } from "./grid";

/**
 * 2 次元の立方 Schrödinger 方程式
 *
 *     i u_t + α Δu + κ |u|² u = 0,   x = (x, y) ∈ 周期の正方形 [xMin, xMin + L)²
 *
 * を Strang 分割の split-step Fourier 法で解く（1 次元の SchrodingerSplitStep の 2 次元版）。
 *
 * - L(h): 線形部分を Fourier 空間で厳密に解く（û_k ↦ e^{−iα|k|²h} û_k）。2 次元 FFT は 1 次元 FFT を行と列に掛ける。
 * - N(h): 非線形部分を各点で厳密に解く（u ↦ e^{iκ|u|²h} u）。
 * - 1 ステップは N(h/2) ∘ L(h) ∘ N(h/2)。連続する N の半ステップはまとめる。時間方向は O(h²)、空間方向はスペクトル精度。
 * - 各部分が L² ノルムを保つので、質量 ∫|u|² は丸め誤差の範囲で保存される。
 *
 * 場は長さ n² の配列に行ごとに並べる（添字 iy·n + ix、点 (x_ix, y_iy)。x と y の格子は同じ）。
 * 2 次元の立方 NLS は L² 臨界（u_λ = λ^{−1} u(x/λ, t/λ²) で質量が変わらない）。
 */
export class CubicNLS2D {
  readonly grid: Grid1D;
  readonly alpha: number;
  readonly kappa: number;
  readonly dt: number;
  readonly n: number;
  /** 現在の解（実部。長さ n²、添字 iy·n + ix） */
  readonly re: Float64Array;
  /** 現在の解（虚部） */
  readonly im: Float64Array;
  t = 0;

  private readonly fft: FFT;
  private readonly linRe: Float64Array;
  private readonly linIm: Float64Array;
  private readonly colRe: Float64Array;
  private readonly colIm: Float64Array;
  private readonly rev: Uint32Array;
  private readonly k: Float64Array;
  /** エネルギーの計算に使う作業用の配列（初めて使うときに作る） */
  private workRe?: Float64Array;
  private workIm?: Float64Array;
  private readonly cosT: Float64Array;
  private readonly sinT: Float64Array;

  constructor(grid: Grid1D, equation: { alpha: number; kappa: number }, dt: number) {
    if (!(dt > 0)) throw new Error(`時間刻みは正にする: dt = ${dt}`);
    this.grid = grid;
    this.alpha = equation.alpha;
    this.kappa = equation.kappa;
    this.dt = dt;
    const n = grid.n;
    this.n = n;
    this.fft = new FFT(n);
    this.re = new Float64Array(n * n);
    this.im = new Float64Array(n * n);
    this.colRe = new Float64Array(n);
    this.colIm = new Float64Array(n);
    this.rev = new Uint32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    this.cosT = new Float64Array(n / 2);
    this.sinT = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      this.cosT[k] = Math.cos((2 * Math.PI * k) / n);
      this.sinT[k] = Math.sin((2 * Math.PI * k) / n);
    }
    const k = wavenumbers(n, grid.length);
    this.k = k;
    this.linRe = new Float64Array(n * n);
    this.linIm = new Float64Array(n * n);
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const phase = -this.alpha * (k[ix]! * k[ix]! + k[iy]! * k[iy]!) * dt;
        this.linRe[iy * n + ix] = Math.cos(phase);
        this.linIm[iy * n + ix] = Math.sin(phase);
      }
    }
  }

  /** 格子点（x・y 共通） */
  points(): Float64Array {
    return gridPoints(this.grid);
  }

  /** 関数 (x, y) ↦ u を格子点で標本化して解に置き、時刻を t にする */
  setFunction(f: (x: number, y: number) => readonly [number, number], t = 0): void {
    const x = this.points();
    const n = this.n;
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const [a, b] = f(x[ix]!, x[iy]!);
        this.re[iy * n + ix] = a;
        this.im[iy * n + ix] = b;
      }
    }
    this.t = t;
  }

  /** 解を（長さ n² の配列で）置き換える */
  setState(re: Float64Array, im: Float64Array, t = 0): void {
    this.re.set(re);
    this.im.set(im);
    this.t = t;
  }

  /** x 軸（y = 0 の行）の上の断面の複製。y = 0 は iy = n/2 の行（区間が [−L/2, L/2) のとき） */
  snapshot(): ComplexField {
    const n = this.n;
    const iy = this.axisRow();
    return { re: this.re.slice(iy * n, iy * n + n), im: this.im.slice(iy * n, iy * n + n) };
  }

  /** y = 0 にいちばん近い行の番号 */
  axisRow(): number {
    return Math.round((0 - this.grid.xMin) / gridSpacing(this.grid));
  }

  /** dt で nSteps ステップ進める */
  step(nSteps = 1): void {
    if (!Number.isInteger(nSteps) || nSteps < 0) throw new Error(`ステップ数は 0 以上の整数にする: ${nSteps}`);
    if (nSteps === 0) return;
    const h = this.dt;
    const nonlinear = this.kappa !== 0;
    if (nonlinear) this.nonlinearStep(h / 2);
    for (let s = 0; s < nSteps; s++) {
      this.linearStep();
      if (nonlinear) this.nonlinearStep(s < nSteps - 1 ? h : h / 2);
    }
    this.t += nSteps * h;
  }

  /** 関数 (x, y) ↦ v との相対 L² 誤差 ‖u − v‖ / ‖v‖（2 次元の格子の上で） */
  relativeErrorTo(v: (x: number, y: number) => readonly [number, number]): number {
    const x = this.points();
    const n = this.n;
    let e = 0;
    let m = 0;
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const [a, b] = v(x[ix]!, x[iy]!);
        const j = iy * n + ix;
        e += (this.re[j]! - a) ** 2 + (this.im[j]! - b) ** 2;
        m += a * a + b * b;
      }
    }
    return Math.sqrt(e / m);
  }

  /** max |u|（2 次元の場全体） */
  supNorm(): number {
    let m = 0;
    const { re, im } = this;
    for (let j = 0; j < re.length; j++) {
      const v = re[j]! * re[j]! + im[j]! * im[j]!;
      if (v > m) m = v;
    }
    return Math.sqrt(m);
  }

  /** 質量 M = ∫|u|² dx dy */
  mass(): number {
    const dx = gridSpacing(this.grid);
    let s = 0;
    const { re, im } = this;
    for (let j = 0; j < re.length; j++) s += re[j]! * re[j]! + im[j]! * im[j]!;
    return s * dx * dx;
  }

  /** ∫|u|⁴ dx dy */
  l4Power4(): number {
    const dx = gridSpacing(this.grid);
    let s = 0;
    const { re, im } = this;
    for (let j = 0; j < re.length; j++) {
      const r2 = re[j]! * re[j]! + im[j]! * im[j]!;
      s += r2 * r2;
    }
    return s * dx * dx;
  }

  /** ∫|∇u|² dx dy（Fourier 空間で Parseval: Σ |k|² |û_k|² · dx²/n²） */
  gradientNormSquared(): number {
    const n = this.n;
    this.workRe ??= new Float64Array(n * n);
    this.workIm ??= new Float64Array(n * n);
    const re = this.workRe;
    const im = this.workIm;
    re.set(this.re);
    im.set(this.im);
    this.fft2(re, im, false);
    const k = this.k;
    let s = 0;
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const j = iy * n + ix;
        s += (k[ix]! * k[ix]! + k[iy]! * k[iy]!) * (re[j]! * re[j]! + im[j]! * im[j]!);
      }
    }
    const dx = gridSpacing(this.grid);
    return (s * dx * dx) / (n * n);
  }

  /** エネルギー H = α∫|∇u|² − (κ/2)∫|u|⁴（保存量） */
  energy(): number {
    return this.alpha * this.gradientNormSquared() - (this.kappa / 2) * this.l4Power4();
  }

  /** 分散 V = ∫|x|²|u|² dx dy（原点まわり。周期区間の格子点の座標そのままで計算する） */
  variance(): number {
    const n = this.n;
    const x = this.points();
    const dx = gridSpacing(this.grid);
    let s = 0;
    for (let iy = 0; iy < n; iy++) {
      const y2 = x[iy]! * x[iy]!;
      for (let ix = 0; ix < n; ix++) {
        const j = iy * n + ix;
        s += (x[ix]! * x[ix]! + y2) * (this.re[j]! * this.re[j]! + this.im[j]! * this.im[j]!);
      }
    }
    return s * dx * dx;
  }

  /**
   * 2 次元 FFT（その場）。inverse なら 1/n² の正規化込み。
   * 行の変換は 1 次元 FFT をそのまま掛け、列の変換は行どうしの butterfly（行全体をまとめて足し引きする）で行う
   * （列を取り出して並べ直すより、メモリを連続に読むので速い）。
   */
  private fft2(re: Float64Array, im: Float64Array, inverse: boolean): void {
    const n = this.n;
    const fft = this.fft;
    for (let iy = 0; iy < n; iy++) {
      const r = re.subarray(iy * n, iy * n + n);
      const i = im.subarray(iy * n, iy * n + n);
      if (inverse) fft.inverse(r, i);
      else fft.forward(r, i);
    }
    // 列方向: 行の並べ替え（ビット反転）
    const rev = this.rev;
    const tr = this.colRe;
    const ti = this.colIm;
    for (let a = 0; a < n; a++) {
      const b = rev[a]!;
      if (b <= a) continue;
      const oa = a * n;
      const ob = b * n;
      tr.set(re.subarray(oa, oa + n));
      ti.set(im.subarray(oa, oa + n));
      re.copyWithin(oa, ob, ob + n);
      im.copyWithin(oa, ob, ob + n);
      re.set(tr, ob);
      im.set(ti, ob);
    }
    const sign = inverse ? 1 : -1;
    const cosT = this.cosT;
    const sinT = this.sinT;
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const stride = n / size;
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cosT[k * stride]!;
          const wi = sign * sinT[k * stride]!;
          const oa = (start + k) * n;
          const ob = oa + half * n;
          for (let ix = 0; ix < n; ix++) {
            const br = re[ob + ix]!;
            const bi = im[ob + ix]!;
            const xr = br * wr - bi * wi;
            const xi = br * wi + bi * wr;
            const ar = re[oa + ix]!;
            const ai = im[oa + ix]!;
            re[ob + ix] = ar - xr;
            im[ob + ix] = ai - xi;
            re[oa + ix] = ar + xr;
            im[oa + ix] = ai + xi;
          }
        }
      }
    }
    if (inverse) {
      const s = 1 / n;
      for (let j = 0; j < re.length; j++) {
        re[j] = re[j]! * s;
        im[j] = im[j]! * s;
      }
    }
  }

  private linearStep(): void {
    const { re, im, linRe, linIm } = this;
    this.fft2(re, im, false);
    for (let j = 0; j < re.length; j++) {
      const a = re[j]!;
      const b = im[j]!;
      re[j] = a * linRe[j]! - b * linIm[j]!;
      im[j] = a * linIm[j]! + b * linRe[j]!;
    }
    this.fft2(re, im, true);
  }

  private nonlinearStep(h: number): void {
    const { re, im } = this;
    const kh = this.kappa * h;
    for (let j = 0; j < re.length; j++) {
      const a = re[j]!;
      const b = im[j]!;
      const phase = kh * (a * a + b * b);
      const c = Math.cos(phase);
      const s = Math.sin(phase);
      re[j] = a * c - b * s;
      im[j] = a * s + b * c;
    }
  }
}

/** 0 次の変形 Bessel 関数 K₀(x)（x > 0）。K₀(x) = ∫₀^∞ e^{−x cosh s} ds を台形則で（被積分関数が二重指数的に減るので丸め誤差まで合う） */
export function besselK0(x: number): number {
  if (!(x > 0)) throw new Error(`K₀ は x > 0 で使う: x = ${x}`);
  const h = 0.02;
  let s = 0.5 * Math.exp(-x);
  for (let j = 1; ; j++) {
    const v = Math.exp(-x * Math.cosh(j * h));
    s += v;
    if (v < 1e-300 || v < 1e-18 * s) break;
  }
  return s * h;
}

/** K₀'(x) = −K₁(x) = −∫₀^∞ cosh s · e^{−x cosh s} ds */
export function besselK0Derivative(x: number): number {
  const h = 0.02;
  let s = 0.5 * Math.exp(-x);
  for (let j = 1; ; j++) {
    const c = Math.cosh(j * h);
    const v = c * Math.exp(-x * c);
    s += v;
    if (v < 1e-300 || v < 1e-18 * s) break;
  }
  return -s * h;
}

/** Townes 解（2 次元の基底状態）R の数値表 */
export interface TownesProfile {
  /** R(0) */
  center: number;
  /** R(r)（r ≥ 0） */
  value: (r: number) => number;
  /** R'(r)（r ≥ 0） */
  derivative: (r: number) => number;
  /** shooting の終わりから K₀ の裾へつなぐ半径 */
  matchRadius: number;
  /** つなぎの係数 c（r ≥ matchRadius で R = c K₀(r)） */
  tailCoefficient: number;
  /** つなぎの点での R' のずれ |R'(r₋) − c K₀'(r₊)|（つなぎの確かさの目安） */
  matchSlopeMismatch: number;
}

const TOWNES_H = 1e-3;
const TOWNES_MATCH = 7;
/** 裾の表の終わり（R(40) ≈ 2.8 K₀(40) < 1e-17） */
const TOWNES_TAIL_END = 40;
/** 二分法の判定に使う shooting の長さ（R(0) のわずかなずれが e^r で育って見分けられるところまで） */
const TOWNES_VERDICT = 16;

/**
 * Townes 解 R: ΔR − R + R³ = 0 の正値・球対称・減衰解（ℝ²）を shooting で求める。
 *
 * 動径の方程式 R'' + R'/r − R + R³ = 0、R'(0) = 0 を r = 0 の近くの級数 R ≈ a + (a − a³) r²/4 から RK4（刻み 1e-3）で解き、
 * R(0) = a を二分法で決める（r ≤ 16 で R が 0 を横切れば a が大きすぎ、R が 0 に届く前に増え始めれば小さすぎ）。
 * 無限遠へ減る解は r が大きいところで c K₀(r) に近いので、r = 7 から先は c K₀(r) でつなぐ
 * （shooting は r が大きいと増える解 I₀ が混ざって不安定になるため）。
 * 表（r ≤ 40、刻み 1e-3）の間は R と R' を使う 3 次の Hermite 補間（誤差は O(h⁴)）。r > 40 では 0 とする。
 */
export function townesProfile(): TownesProfile {
  const h = TOWNES_H;
  const steps = Math.round(TOWNES_MATCH / h);
  const verdictSteps = Math.round(TOWNES_VERDICT / h);
  const r0 = h;
  const rhs = (r: number, R: number, P: number): [number, number] => [P, -P / r + R - R * R * R];
  /** a から shooting して、表（r = 0, h, …）と判定（+1: 大きすぎ、−1: 小さすぎ、0: 最後まで正で減り続けた）を返す */
  const shoot = (a: number, record: boolean): { verdict: number; R?: Float64Array; P?: Float64Array } => {
    const Rt = record ? new Float64Array(steps + 1) : undefined;
    const Pt = record ? new Float64Array(steps + 1) : undefined;
    const last = record ? steps : verdictSteps;
    const c2 = (a - a * a * a) / 4;
    let R = a + c2 * r0 * r0;
    let P = 2 * c2 * r0;
    if (Rt && Pt) {
      Rt[0] = a;
      Pt[0] = 0;
      Rt[1] = R;
      Pt[1] = P;
    }
    for (let i = 1; i < last; i++) {
      const r = i * h;
      const [k1r, k1p] = rhs(r, R, P);
      const [k2r, k2p] = rhs(r + h / 2, R + (h / 2) * k1r, P + (h / 2) * k1p);
      const [k3r, k3p] = rhs(r + h / 2, R + (h / 2) * k2r, P + (h / 2) * k2p);
      const [k4r, k4p] = rhs(r + h, R + h * k3r, P + h * k3p);
      R += (h / 6) * (k1r + 2 * k2r + 2 * k3r + k4r);
      P += (h / 6) * (k1p + 2 * k2p + 2 * k3p + k4p);
      if (Rt && Pt) {
        Rt[i + 1] = R;
        Pt[i + 1] = P;
      }
      if (record) continue;
      if (R < 0) return { verdict: 1 };
      if (P > 0) return { verdict: -1 };
    }
    return { verdict: 0, R: Rt, P: Pt };
  };
  let lo = 2;
  let hi = 2.5;
  for (let it = 0; it < 80; it++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    const v = shoot(mid, false).verdict;
    if (v > 0) hi = mid;
    else lo = mid; // 0（最後まで正で減る）も小さすぎの側として扱い、二分法を丸め誤差まで続ける
  }
  const a = lo;
  // r ≤ 7 では二分法の両端の解の差は丸め誤差の程度なので、表は記録するだけで判定しない
  const rec = shoot(a, true);
  const Rt = rec.R!;
  const Pt = rec.P!;
  if (!(Rt[steps]! > 0 && Pt[steps]! < 0)) throw new Error(`Townes 解の shooting が r = ${TOWNES_MATCH} まで正で減り続けない（R(0) = ${a}）`);
  const rm = steps * h;
  const k0m = besselK0(rm);
  const c = Rt[steps]! / k0m;
  const mismatch = Math.abs(Pt[steps]! - c * besselK0Derivative(rm));
  // r ≥ 7 の裾 c K₀(r) も r = 40 まで同じ刻みで表にする（K₀ の積分を毎回計算しないため）。r > 40 では R < 1e-17 なので 0 とする
  const tailSteps = Math.round((TOWNES_TAIL_END - rm) / h);
  const Kt = new Float64Array(tailSteps + 1);
  const KPt = new Float64Array(tailSteps + 1);
  for (let i = 0; i <= tailSteps; i++) {
    Kt[i] = c * besselK0(rm + i * h);
    KPt[i] = c * besselK0Derivative(rm + i * h);
  }
  const hermite = (Y: Float64Array, D: Float64Array, i: number, s: number, deriv: boolean): number => {
    const y0 = Y[i]!;
    const y1 = Y[i + 1]!;
    const m0 = D[i]! * h;
    const m1 = D[i + 1]! * h;
    const s2 = s * s;
    if (deriv) return ((6 * s2 - 6 * s) * y0 + (3 * s2 - 4 * s + 1) * m0 + (-6 * s2 + 6 * s) * y1 + (3 * s2 - 2 * s) * m1) / h;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * y1 + (s3 - s2) * m1;
  };
  const evaluate = (r: number, deriv: boolean): number => {
    const x = Math.abs(r);
    if (x < rm) {
      const i = Math.min(steps - 1, Math.floor(x / h));
      return hermite(Rt, Pt, i, (x - i * h) / h, deriv);
    }
    if (x >= TOWNES_TAIL_END) return 0;
    const i = Math.min(tailSteps - 1, Math.floor((x - rm) / h));
    return hermite(Kt, KPt, i, (x - rm - i * h) / h, deriv);
  };
  const value = (r: number): number => evaluate(r, false);
  const derivative = (r: number): number => evaluate(r, true);
  return { center: a, value, derivative, matchRadius: rm, tailCoefficient: c, matchSlopeMismatch: mismatch };
}

/**
 * Townes 解の積分（数値表から Simpson 則で。r > 7 の裾は c K₀ を r = 40 まで）。
 * - mass: M[R] = 2π ∫ R² r dr
 * - gradient: ∫|∇R|² = 2π ∫ R'² r dr
 * - l4: ∫ R⁴ = 2π ∫ R⁴ r dr
 * - moment: ∫ |y|² R² = 2π ∫ R² r³ dr
 */
export function townesIntegrals(p: TownesProfile): { mass: number; gradient: number; l4: number; moment: number } {
  const simpson = (f: (r: number) => number, a: number, b: number, m: number): number => {
    const h = (b - a) / m;
    let s = f(a) + f(b);
    for (let i = 1; i < m; i++) s += (i % 2 === 1 ? 4 : 2) * f(a + i * h);
    return (s * h) / 3;
  };
  const dR = p.derivative;
  const rm = p.matchRadius;
  const both = (f: (r: number) => number) => 2 * Math.PI * (simpson(f, 0, rm, 14000) + simpson(f, rm, TOWNES_TAIL_END, 66000));
  return {
    mass: both((r) => p.value(r) ** 2 * r),
    gradient: both((r) => dR(r) ** 2 * r),
    l4: both((r) => p.value(r) ** 4 * r),
    moment: both((r) => p.value(r) ** 2 * r ** 3),
  };
}
