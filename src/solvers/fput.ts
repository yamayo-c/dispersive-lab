import type { ComplexField } from "./grid";

/**
 * Fermi–Pasta–Ulam–Tsingou（FPUT）の α 格子、両端固定
 *
 *     ẍ_j = V'(x_{j+1} − x_j) − V'(x_j − x_{j−1}),   j = 1, …, N − 1,   x_0 = x_N = 0,
 *     V(r) = r²/2 + (α/3) r³   （V'(r) = r + α r²）
 *
 * を velocity Verlet（シンプレクティック、2 次）で解く。質量・ばね定数は 1。
 *
 *     p ← p + (h/2) F(x),   x ← x + h p,   p ← p + (h/2) F(x).
 *
 * 保存量は全エネルギー H = Σ_j p_j²/2 + Σ_{j=0}^{N−1} V(x_{j+1} − x_j)。
 * シンプレクティックな方法なので、H のずれは長時間でも O(h²) の幅にとどまる（増え続けない）。
 *
 * 基準モード（線形化した格子の固有振動）は正弦変換（DST-I。直交規格化されている）
 *
 *     Q_k = √(2/N) Σ_{j=1}^{N−1} x_j sin(jkπ/N),   P_k も同じ変換,   k = 1, …, N − 1,
 *
 * で、振動数は ω_k = 2 sin(kπ/(2N))、モードのエネルギーは E_k = (P_k² + ω_k² Q_k²)/2。
 * α = 0 なら Σ_k E_k = H で、各 E_k が保存される（モードの間でエネルギーが移らない）。
 */
export class FputSolver {
  /** 区間の数（質点は j = 1, …, N − 1 の N − 1 個が動く） */
  readonly N: number;
  readonly alpha: number;
  readonly dt: number;
  t = 0;

  /** 変位 x_0 … x_N（両端は 0 のまま） */
  readonly x: Float64Array;
  /** 運動量 p_0 … p_N（両端は 0 のまま） */
  readonly p: Float64Array;
  /** 今の x での力 F_j（velocity Verlet で前の半ステップの値を使い回す） */
  private readonly force: Float64Array;
  /** sin(jkπ/N)·√(2/N) の表（行 k、列 j） */
  private readonly sinTable: Float64Array;
  /** ω_k = 2 sin(kπ/(2N))（k = 0 … N − 1。k = 0 は使わない） */
  readonly omega: Float64Array;

  /** snapshot が返すもの: "modes" はモードのエネルギーの割合 E_k/ΣE、"displacement" は変位 x_j */
  view: "modes" | "displacement";

  constructor(N: number, alpha: number, dt: number, view: "modes" | "displacement" = "displacement") {
    if (!Number.isInteger(N) || N < 2) throw new Error(`区間の数 N は 2 以上の整数にする: ${N}`);
    if (!(dt > 0)) throw new Error(`時間刻みは正にする: dt = ${dt}`);
    this.N = N;
    this.alpha = alpha;
    this.dt = dt;
    this.view = view;
    this.x = new Float64Array(N + 1);
    this.p = new Float64Array(N + 1);
    this.force = new Float64Array(N + 1);
    const c = Math.sqrt(2 / N);
    this.sinTable = new Float64Array(N * N);
    for (let k = 1; k < N; k++) for (let j = 1; j < N; j++) this.sinTable[k * N + j] = c * Math.sin((j * k * Math.PI) / N);
    this.omega = new Float64Array(N);
    for (let k = 1; k < N; k++) this.omega[k] = 2 * Math.sin((k * Math.PI) / (2 * N));
  }

  /** 変位と運動量を入れる（長さ N + 1。両端は 0 にする） */
  setState(x: ArrayLike<number>, p: ArrayLike<number>, t = 0): void {
    if (x.length !== this.N + 1 || p.length !== this.N + 1) throw new Error(`長さは N + 1 = ${this.N + 1} にする`);
    for (let j = 0; j <= this.N; j++) {
      this.x[j] = x[j]!;
      this.p[j] = p[j]!;
    }
    this.x[0] = this.x[this.N] = 0;
    this.p[0] = this.p[this.N] = 0;
    this.t = t;
    this.computeForce();
  }

  private computeForce(): void {
    const { x, force, alpha, N } = this;
    // r_j = x_{j+1} − x_j（j = 0 … N − 1）、F_j = V'(r_j) − V'(r_{j−1})
    let prev = x[1]! - x[0]!;
    let vPrev = prev + alpha * prev * prev;
    for (let j = 1; j < N; j++) {
      const r = x[j + 1]! - x[j]!;
      const v = r + alpha * r * r;
      force[j] = v - vPrev;
      vPrev = v;
    }
  }

  step(nSteps = 1): void {
    const { x, p, force, N, dt } = this;
    const half = dt / 2;
    for (let s = 0; s < nSteps; s++) {
      for (let j = 1; j < N; j++) p[j]! += half * force[j]!;
      for (let j = 1; j < N; j++) x[j]! += dt * p[j]!;
      this.computeForce();
      for (let j = 1; j < N; j++) p[j]! += half * force[j]!;
      this.t += dt;
    }
  }

  /** 全エネルギー H = Σ p_j²/2 + Σ_{j=0}^{N−1} V(x_{j+1} − x_j) */
  energy(): number {
    const { x, p, alpha, N } = this;
    let h = 0;
    for (let j = 1; j < N; j++) h += (p[j]! * p[j]!) / 2;
    for (let j = 0; j < N; j++) {
      const r = x[j + 1]! - x[j]!;
      h += (r * r) / 2 + (alpha * r * r * r) / 3;
    }
    return h;
  }

  /** モードのエネルギー E_k = (P_k² + ω_k² Q_k²)/2（k = 0 … N − 1。E_0 = 0） */
  modeEnergies(): Float64Array {
    const { x, p, N, sinTable, omega } = this;
    const e = new Float64Array(N);
    for (let k = 1; k < N; k++) {
      let q = 0;
      let pk = 0;
      const row = k * N;
      for (let j = 1; j < N; j++) {
        q += sinTable[row + j]! * x[j]!;
        pk += sinTable[row + j]! * p[j]!;
      }
      e[k] = (pk * pk + omega[k]! * omega[k]! * q * q) / 2;
    }
    return e;
  }

  /** E_k / Σ_k E_k（k = 0 … N − 1。割合の和は 1） */
  modeFractions(): Float64Array {
    const e = this.modeEnergies();
    let s = 0;
    for (const v of e) s += v;
    if (s > 0) for (let k = 0; k < e.length; k++) e[k]! /= s;
    return e;
  }

  /** 画面に出す場（view による）。長さ N、虚部は 0 */
  snapshot(): ComplexField {
    return this.view === "modes" ? { re: this.modeFractions(), im: new Float64Array(this.N) } : this.displacement();
  }

  /** 変位 x_0 … x_{N−1}（x_N = x_0 = 0 なので、周期 N の格子として描ける）。虚部は 0 */
  displacement(): ComplexField {
    return { re: this.x.slice(0, this.N), im: new Float64Array(this.N) };
  }
}
