import { gridPoints, type Grid1D } from "./grid";
import { KleinGordonSplitStep } from "./kleinGordon";

/**
 * sine-Gordon 方程式
 *
 *     u_tt − u_xx + sin u = 0,   u は実数値、x ∈ [xMin, xMin + L)
 *
 * を Fourier スペクトル法 + 分割法で解く。状態は (u, v = u_t) の 2 本の実配列。
 *
 * 分割: u_tt = (u_xx − u) + (u − sin u)。線形 Klein–Gordon の厳密な流れ L(h) と、各点の N(h): v ← v + h (u − sin u) を
 * Strang 分割にし、Yoshida の 4 次の合成にする（共通部分は src/solvers/kleinGordon.ts の KleinGordonSplitStep）。
 *
 * 位相的な電荷（巻き数）: u(xMin + L) − u(xMin) = 2π·winding の解（キンク）は周期関数ではないので、
 * ramp(x) = 2π·winding·(x − xMin)/L を引いた w = u − ramp を周期関数として持つ。ramp_xx = 0 なので
 * L は w にそのまま作用させ（w_tt = w_xx − w）、N を v ← v + h (w − sin(w + ramp)) にすると、
 * 合わせて u_tt = u_xx − sin u になる。sin が 2π 周期なので、端でも滑らか。
 */
export class SineGordonSolver extends KleinGordonSplitStep {
  /** 区間の端から端までの u の増え方 ÷ 2π */
  readonly winding: number;
  /** ramp(x_j) = 2π·winding·(x_j − xMin)/L */
  private readonly ramp: Float64Array;

  constructor(grid: Grid1D, dt: number, winding = 0) {
    super(grid, dt);
    if (!Number.isInteger(winding)) throw new Error(`巻き数は整数にする: ${winding}`);
    this.winding = winding;
    const x = gridPoints(grid);
    this.ramp = x.map((xi) => (2 * Math.PI * winding * (xi - grid.xMin)) / grid.length);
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

  /** N(h): v ← v + h (u − sin u)、u = w + ramp */
  protected kick(h: number): void {
    const { w, v, ramp } = this;
    for (let j = 0; j < this.grid.n; j++) {
      const wj = w[j]!;
      v[j] = v[j]! + h * (wj - Math.sin(wj + ramp[j]!));
    }
  }
}
