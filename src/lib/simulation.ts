import { gridPoints, sampleField, type ComplexField, type Grid1D } from "../solvers/grid";
import { FputSolver } from "../solvers/fput";
import { KdvSolver } from "../solvers/kdv";
import { LinearDispersive } from "../solvers/linear";
import { CubicNLS2D } from "../solvers/nls2d";
import { CubicKleinGordon } from "../solvers/kleinGordon";
import { SchrodingerSplitStep, type SchrodingerEquation } from "../solvers/schrodinger";
import { SineGordonSolver } from "../solvers/sineGordon";

/**
 * 現象ページの sim.ts が default export する「シミュレーションの定義」。
 *
 * - params: ページで操作できるパラメータ。値は URL のクエリ（?key=value）に保存される。
 * - setup:  パラメータから、格子・方程式・時間刻み・初期値などを作る。
 *           ブラウザ（Web Worker）と検証テスト（Node）の両方がこの関数を呼ぶので、
 *           ページで動く計算とテストで検証する計算は同じものになる。
 */
export interface SimDefinition<S extends SimSetup = SimSetup> {
  params: readonly ParamSpec[];
  setup(params: ParamValues): S;
}

export interface ParamSpec {
  /** URL のクエリに使う名前（英数字） */
  key: string;
  /** 画面に出す名前。KaTeX は使えないので Unicode で書く（例: "k₀"） */
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  /** 補足の説明（任意） */
  description?: string;
  /** スライダーの横に出す値の表示（任意。省略時は数値のまま）。選択肢の番号を名前で見せるときに使う */
  format?: (value: number) => string;
}

export type ParamValues = Readonly<Record<string, number>>;

/** 非線形 Schrödinger 方程式（線形・立方・5 次など）の split-step 計算の設定 */
export interface SchrodingerSetup {
  kind: "schrodinger";
  grid: Grid1D;
  equation: SchrodingerEquation;
  /**
   * 打ち切りの高さ（任意）。max|u| がこれ以上になったら、tEnd の前でも計算を止める（reachedStop）。
   * 爆発する解のように、格子で解けなくなる先を「現象」として見せないために使う。
   */
  stopAt?: number;
  /**
   * 画面に出す追加の誤差（任意）。値の絶対値を、保存量のずれと同じグラフと読み出しに出す
   * （virial 恒等式とのずれなど、理論の式と比べた量）。
   */
  checks?: readonly SimCheck[];
  /** 時間刻み */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** ここまで進めたら止める時刻（dt の整数倍にする） */
  tEnd: number;
  /** 初期値 u₀(x) = [Re, Im] */
  initial: (x: number) => readonly [number, number];
  /** 厳密解がある場合 u(x, t) = [Re, Im]。描画に重ね、誤差を表示する */
  exact?: (x: number, t: number) => readonly [number, number];
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の最大値から決める） */
  yRange?: readonly [number, number];
  /** 横軸の表示範囲（省略時は区間全体）。計算は区間全体で行い、表示だけを絞る */
  xRange?: readonly [number, number];
}

/** 画面に出す追加の誤差。compute(u, t) の絶対値をそのまま出す */
export interface SimCheck {
  label: string;
  compute: (u: ComplexField, t: number) => number;
}

/** グラフに縦線で重ねる印（理論上の位置など） */
export interface Marker {
  x: number;
  label: string;
}

/** KdV 方程式 u_t + 6uu_x + u_xxx = 0（u は実数値）の擬スペクトル法 + 積分因子 RK4 の計算の設定 */
export interface KdvSetup {
  kind: "kdv";
  grid: Grid1D;
  /** 時間刻み */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** 計算を始める時刻（省略時は 0）。厳密解の時刻と揃えて表示するときに使う */
  tStart?: number;
  /** ここまで進めたら止める時刻（tEnd − tStart を dt の整数倍にする） */
  tEnd: number;
  /** 初期値 u(x, tStart)（実数値） */
  initial: (x: number) => number;
  /** 厳密解がある場合 u(x, t)。描画に重ね、誤差を表示する */
  exact?: (x: number, t: number) => number;
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の最大値から決める） */
  yRange?: readonly [number, number];
  /** 非線形項に 2/3 則のエイリアス除去を入れる（省略時は入れない）。src/solvers/kdv.ts の KdvOptions */
  dealias?: boolean;
}

/**
 * 分散関係 ω(k) をもつ線形の方程式（平面波 e^{i(kx − ωt)} が解になるもの）を Fourier 乗数で厳密に解く計算の設定。
 * src/solvers/linear.ts の LinearDispersive。線形 Schrödinger（ω = αk²）、Airy（ω = −k³）、
 * Klein–Gordon の正の振動数の枝（ω = √(1 + k²)）、移流（ω = ck）などを同じ形で扱う。
 */
export interface LinearSetup {
  kind: "linear";
  grid: Grid1D;
  /** 分散関係 ω(k)。実数を返す */
  omega: (k: number) => number;
  /** 時間刻み（時間方向の誤差は無いので、描画の間隔を決めるだけ） */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** ここまで進めたら止める時刻（dt の整数倍にする） */
  tEnd: number;
  /** 初期値 u₀(x) = [Re, Im] */
  initial: (x: number) => readonly [number, number];
  /** 厳密解がある場合 u(x, t) = [Re, Im]。描画に重ね、誤差を表示する */
  exact?: (x: number, t: number) => readonly [number, number];
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の最大値から決める） */
  yRange?: readonly [number, number];
  /** 横軸の表示範囲（省略時は区間全体） */
  xRange?: readonly [number, number];
  /**
   * 描き方（省略時は "complex"）。
   * - "complex": ほかの複素数の場と同じ（|u|・Re u・Im u を切り替える）。
   * - "re": 実部 Re u を実数の場として描く（線グラフ・時空図の帯・一覧のサムネイルとも Re u）。
   *   平面波の山のように、|u| では見えない位相の動きを見せるときに使う。
   */
  view?: "complex" | "re";
  /** 線グラフに最初から Re u も描く（view が "complex" のときだけ。読み手は切り替えられる） */
  showRe?: boolean;
}

/**
 * sine-Gordon 方程式 u_tt − u_xx + sin u = 0（u は実数値）を Fourier スペクトル法 + 4 次の分割法で解く計算の設定。
 * src/solvers/sineGordon.ts の SineGordonSolver。状態は (u, u_t)。
 */
export interface SineGordonSetup {
  kind: "sine-gordon";
  grid: Grid1D;
  /** 区間の端から端までの u の増え方 ÷ 2π（キンク 1 個で 1、キンク 2 個で 2。省略時は 0） */
  winding?: number;
  /** 時間刻み */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** 計算を始める時刻（省略時は 0） */
  tStart?: number;
  /** ここまで進めたら止める時刻（tEnd − tStart を dt の整数倍にする） */
  tEnd: number;
  /** 初期値 [u(x, tStart), u_t(x, tStart)] */
  initial: (x: number) => readonly [number, number];
  /** 厳密解がある場合 u(x, t)。描画に重ね、誤差を表示する */
  exact?: (x: number, t: number) => number;
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の最大値から決める） */
  yRange?: readonly [number, number];
}

/**
 * 立方の非線形 Klein–Gordon 方程式 u_tt − u_xx + u = λu³（u は実数値、周期境界）を Fourier スペクトル法 + 4 次の分割法で解く計算の設定。
 * src/solvers/kleinGordon.ts の CubicKleinGordon。状態は (u, u_t)。
 */
export interface KleinGordonSetup {
  kind: "klein-gordon";
  grid: Grid1D;
  /** 非線形項の係数 λ（λ > 0 で復元力が弱まる側、λ < 0 で強まる側、λ = 0 で線形） */
  lambda: number;
  /** 時間刻み */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** ここまで進めたら止める時刻（dt の整数倍にする） */
  tEnd: number;
  /** 初期値 [u(x, 0), u_t(x, 0)] */
  initial: (x: number) => readonly [number, number];
  /**
   * 同じ初期値の線形 Klein–Gordon 方程式（λ = 0）の解を、比較のために破線で重ねる（任意。src/solvers/kleinGordon.ts の
   * FreeKleinGordon で各時刻に厳密に求める）。厳密解ではないので、画面では「線形の解」と呼び、誤差は出さない。
   */
  linearReference?: boolean;
  /**
   * 表示の倍率（任意）。線グラフ・時空図の帯・一覧のサムネイル・CSV に、u の代わりに factor(t)·u を出す（計算と保存量には使わない）。
   * 分散で t^{−1/2} のように減る解の形を、後の時刻まで同じ大きさで見せるために使う。label は縦軸の名前、column は CSV の列の名前。
   */
  displayScale?: { label: string; column: string; factor: (t: number) => number };
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の最大値から決める） */
  yRange?: readonly [number, number];
  /** 横軸の表示範囲（省略時は区間全体） */
  xRange?: readonly [number, number];
}

/**
 * 2 次元の立方 Schrödinger 方程式 i u_t + αΔu + κ|u|²u = 0 を周期の正方形 [xMin, xMin + L)² で split-step Fourier 法で解く計算の設定。
 * src/solvers/nls2d.ts の CubicNLS2D。画面（線グラフ・時空図・サムネイル）には x 軸（y = 0）の上の断面 u(x, 0, t) を出す。
 * 保存量・打ち切り・厳密解との誤差は 2 次元の場全体で測る。
 */
export interface Schrodinger2DSetup {
  kind: "nls2d";
  /** x・y 共通の格子（正方形） */
  grid: Grid1D;
  equation: { alpha: number; kappa: number };
  /** 打ち切りの高さ（任意）。2 次元の場全体の max|u| がこれ以上になったら止める（SchrodingerSetup の stopAt と同じ） */
  stopAt?: number;
  /** 画面に出す追加の誤差（任意）。2 次元の場を持つ solver から計算する */
  checks?: readonly Sim2DCheck[];
  /** 時間刻み */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** ここまで進めたら止める時刻（dt の整数倍にする） */
  tEnd: number;
  /** 初期値 u₀(x, y) = [Re, Im] */
  initial: (x: number, y: number) => readonly [number, number];
  /** 厳密解がある場合 u(x, y, t) = [Re, Im]。断面を描画に重ね、2 次元の相対 L² 誤差を表示する */
  exact?: (x: number, y: number, t: number) => readonly [number, number];
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の断面の最大値から決める） */
  yRange?: readonly [number, number];
  /** 横軸の表示範囲（省略時は区間全体） */
  xRange?: readonly [number, number];
}

/** 2 次元の計算の追加の誤差。compute(solver, t) の絶対値をそのまま出す */
export interface Sim2DCheck {
  label: string;
  compute: (solver: CubicNLS2D, t: number) => number;
}

/**
 * Fermi–Pasta–Ulam–Tsingou の α 格子（両端固定）を velocity Verlet で解く計算の設定。src/solvers/fput.ts の FputSolver。
 * 格子は x_0 = x_N = 0 で、j = 1, …, N − 1 の質点が動く。画面の横軸は格子の番号 j（view が "displacement"）
 * か、モードの番号 k（view が "modes"）で、grid は makeGrid(N, N, 0)（点 0, 1, …, N − 1）にする。
 */
export interface FputSetup {
  kind: "fput";
  /** makeGrid(N, N, 0)。N は区間の数（2 のべき） */
  grid: Grid1D;
  /** 3 次のばねの係数 α（V(r) = r²/2 + (α/3) r³） */
  alpha: number;
  /** 画面に出すもの: "modes" はモードのエネルギーの割合 E_k/ΣE（k = 0 … N − 1。E_0 = 0）、"displacement" は変位 x_j */
  view: "modes" | "displacement";
  /** 時間刻み */
  dt: number;
  /** 描画 1 回あたりに進めるステップ数 */
  stepsPerFrame: number;
  /** ここまで進めたら止める時刻（dt の整数倍にする） */
  tEnd: number;
  /** 初期値 [x_j, p_j]（j = 0 … N。両端の値は 0 に直す） */
  initial: (j: number) => readonly [number, number];
  /** 時刻 t でグラフに重ねる縦線の印（任意） */
  markers?: (t: number) => readonly Marker[];
  /** 縦軸の表示範囲（省略時は初期値の最大値から決める） */
  yRange?: readonly [number, number];
  /** 横軸の表示範囲（省略時は 0 … N） */
  xRange?: readonly [number, number];
}

/** 方程式の種類が増えたらここに union で足す */
export type SimSetup = SchrodingerSetup | KdvSetup | LinearSetup | SineGordonSetup | KleinGordonSetup | Schrodinger2DSetup | FputSetup;

/** 時間発展の solver に共通の操作 */
export interface SimSolver {
  readonly t: number;
  step(nSteps?: number): void;
  /** 現在の解（実数値の方程式では虚部が 0） */
  snapshot(): ComplexField;
}

/** max_j |u_j| */
export function supNorm(u: ComplexField): number {
  let m = 0;
  for (let j = 0; j < u.re.length; j++) m = Math.max(m, Math.hypot(u.re[j]!, u.im[j]!));
  return m;
}

/** 設定の打ち切りの高さ（stopAt）に達したか。stopAt の無い設定では常に false */
export function reachedStop(setup: SimSetup, solver: SimSolver): boolean {
  if (setup.kind === "nls2d") return setup.stopAt !== undefined && (solver as CubicNLS2D).supNorm() >= setup.stopAt;
  return setup.kind === "schrodinger" && setup.stopAt !== undefined && supNorm(solver.snapshot()) >= setup.stopAt;
}

/**
 * solver を最大 steps ステップ進める。設定に打ち切りの高さ（stopAt）があれば 1 ステップごとに max|u| を確かめ、
 * 達したらそこで止める。進めたステップ数と、打ち切ったかを返す。
 */
export function advance(setup: SimSetup, solver: SimSolver, steps: number): { steps: number; stopped: boolean } {
  if (setup.kind === "nls2d" && setup.stopAt !== undefined) {
    const nls2 = solver as CubicNLS2D;
    for (let s = 0; s < steps; s++) {
      nls2.step(1);
      if (nls2.supNorm() >= setup.stopAt) return { steps: s + 1, stopped: true };
    }
    return { steps, stopped: false };
  }
  if (setup.kind !== "schrodinger" || setup.stopAt === undefined) {
    solver.step(steps);
    return { steps, stopped: false };
  }
  const nls = solver as SchrodingerSplitStep;
  const limit = setup.stopAt * setup.stopAt;
  for (let s = 0; s < steps; s++) {
    nls.step(1);
    const { re, im } = nls;
    for (let j = 0; j < re.length; j++) {
      if (re[j]! * re[j]! + im[j]! * im[j]! >= limit) return { steps: s + 1, stopped: true };
    }
  }
  return { steps, stopped: false };
}

/** 型を付けるための恒等関数 */
export function defineSim<S extends SimSetup>(def: SimDefinition<S>): SimDefinition<S> {
  return def;
}

export function defaultParams(def: SimDefinition<SimSetup>): Record<string, number> {
  return Object.fromEntries(def.params.map((p) => [p.key, p.default]));
}

/** 値を範囲に収め、step の格子に丸める */
export function clampParam(spec: ParamSpec, value: number): number {
  if (!Number.isFinite(value)) return spec.default;
  const v = Math.min(spec.max, Math.max(spec.min, value));
  const n = Math.round((v - spec.min) / spec.step);
  // 0.1 刻みなどで出る 2.0000000000000004 のような値を表示用に整える
  return Number((spec.min + n * spec.step).toPrecision(12));
}

/** URL のクエリからパラメータを読む。無い・不正な値は既定値にする */
export function paramsFromQuery(def: SimDefinition<SimSetup>, query: URLSearchParams): Record<string, number> {
  const out: Record<string, number> = {};
  for (const spec of def.params) {
    const raw = query.get(spec.key);
    out[spec.key] = raw === null || raw.trim() === "" ? spec.default : clampParam(spec, Number(raw));
  }
  return out;
}

/** パラメータを URL のクエリに書く。既定値のものは省く */
export function paramsToQuery(def: SimDefinition<SimSetup>, values: ParamValues, base?: URLSearchParams): URLSearchParams {
  const q = new URLSearchParams(base);
  for (const spec of def.params) {
    const v = values[spec.key];
    if (v === undefined || v === spec.default) q.delete(spec.key);
    else q.set(spec.key, String(v));
  }
  return q;
}

/** 実数の場として描くか（KdV・sine-Gordon・非線形 Klein–Gordon と、Re u を描く線形の設定） */
export function isRealView(setup: SimSetup): boolean {
  return (
    setup.kind === "kdv" ||
    setup.kind === "sine-gordon" ||
    setup.kind === "klein-gordon" ||
    setup.kind === "fput" ||
    (setup.kind === "linear" && setup.view === "re")
  );
}

/** 画面に出す場の名前（実数の場として描くときの縦軸・凡例。複素数の場では "u"） */
export function fieldLabel(setup: SimSetup): string {
  if (setup.kind === "fput") return setup.view === "modes" ? "Eₖ/ΣE" : "x";
  if (setup.kind === "klein-gordon") return setup.displayScale?.label ?? "u";
  return setup.kind === "linear" && setup.view === "re" ? "Re u" : "u";
}

/** 表示の倍率（KleinGordonSetup の displayScale。無ければ 1） */
export function displayFactor(setup: SimSetup, t: number): number {
  return setup.kind === "klein-gordon" && setup.displayScale ? setup.displayScale.factor(t) : 1;
}

/** 画面に出す場（表示の倍率を掛けたもの。倍率が 1 ならそのまま返す） */
export function displayField(setup: SimSetup, u: ComplexField, t: number): ComplexField {
  const f = displayFactor(setup, t);
  if (f === 1) return u;
  return { re: u.re.map((v) => v * f), im: u.im.map((v) => v * f) };
}

/** 破線で重ねる比較の解の名前と CSV の列の名前（厳密解なら undefined。KleinGordonSetup の linearReference では「線形の解」） */
export function referenceInfo(setup: SimSetup): { label: string; column: string } | undefined {
  return setup.kind === "klein-gordon" && setup.linearReference ? { label: "線形の解（λ = 0）", column: "linear" } : undefined;
}

/** 横軸の名前（FPUT 格子では格子の番号 j かモードの番号 k、ほかは x） */
export function axisLabel(setup: SimSetup): string {
  if (setup.kind === "fput") return setup.view === "modes" ? "k" : "j";
  return "x";
}

/** CSV に書き出すときの、実数の場の列の名前 */
export function fieldColumn(setup: SimSetup): string {
  if (setup.kind === "fput") return setup.view === "modes" ? "energy_fraction" : "displacement";
  if (setup.kind === "klein-gordon") return setup.displayScale?.column ?? "u";
  return setup.kind === "linear" && setup.view === "re" ? "re_u" : "u";
}

/** 破線で重ねる解（厳密解、または KleinGordonSetup の線形の解）を持つ設定か */
export function hasExactSolution(setup: SimSetup): boolean {
  if (setup.kind === "klein-gordon") return setup.linearReference === true;
  return setup.kind !== "fput" && setup.exact !== undefined;
}

/** 横軸の表示範囲（設定に無ければ undefined = 区間全体） */
export function viewRange(setup: SimSetup): readonly [number, number] | undefined {
  return setup.kind === "kdv" || setup.kind === "sine-gordon" ? undefined : setup.xRange;
}

/** 計算を始める時刻（KdV・sine-Gordon の設定で tStart を与えたときだけ 0 以外） */
export function startTime(setup: SimSetup): number {
  return setup.kind === "kdv" || setup.kind === "sine-gordon" ? (setup.tStart ?? 0) : 0;
}

/** tStart から tEnd まで進むのに必要なステップ数。tEnd − tStart が dt の整数倍でなければ例外 */
export function totalSteps(setup: SimSetup): number {
  const span = setup.tEnd - startTime(setup);
  const n = Math.round(span / setup.dt);
  if (!(n >= 0) || Math.abs(n * setup.dt - span) > 1e-9 * Math.max(1, Math.abs(span))) {
    throw new Error(`tEnd − tStart = ${span} が dt = ${setup.dt} の整数倍になっていない`);
  }
  return n;
}

/** 設定から solver を作り、初期値を入れる */
export function createSolver(setup: SchrodingerSetup): SchrodingerSplitStep;
export function createSolver(setup: KdvSetup): KdvSolver;
export function createSolver(setup: LinearSetup): LinearDispersive;
export function createSolver(setup: SineGordonSetup): SineGordonSolver;
export function createSolver(setup: KleinGordonSetup): CubicKleinGordon;
export function createSolver(setup: Schrodinger2DSetup): CubicNLS2D;
export function createSolver(setup: FputSetup): FputSolver;
export function createSolver(
  setup: SimSetup,
): SchrodingerSplitStep | KdvSolver | LinearDispersive | SineGordonSolver | CubicKleinGordon | CubicNLS2D | FputSolver;
export function createSolver(
  setup: SimSetup,
): SchrodingerSplitStep | KdvSolver | LinearDispersive | SineGordonSolver | CubicKleinGordon | CubicNLS2D | FputSolver {
  if (setup.kind === "fput") {
    const N = setup.grid.n;
    if (setup.grid.length !== N || setup.grid.xMin !== 0) throw new Error("FPUT 格子の grid は makeGrid(N, N, 0) にする");
    const solver = new FputSolver(N, setup.alpha, setup.dt, setup.view);
    const x = new Float64Array(N + 1);
    const p = new Float64Array(N + 1);
    for (let j = 0; j <= N; j++) [x[j], p[j]] = setup.initial(j);
    solver.setState(x, p, 0);
    return solver;
  }
  if (setup.kind === "nls2d") {
    const solver = new CubicNLS2D(setup.grid, setup.equation, setup.dt);
    solver.setFunction(setup.initial, 0);
    return solver;
  }
  if (setup.kind === "sine-gordon") {
    const solver = new SineGordonSolver(setup.grid, setup.dt, setup.winding ?? 0);
    const x = gridPoints(setup.grid);
    const u = new Float64Array(setup.grid.n);
    const ut = new Float64Array(setup.grid.n);
    for (let j = 0; j < setup.grid.n; j++) {
      const [a, b] = setup.initial(x[j]!);
      u[j] = a;
      ut[j] = b;
    }
    solver.setState(u, ut, startTime(setup));
    return solver;
  }
  if (setup.kind === "klein-gordon") {
    const solver = new CubicKleinGordon(setup.grid, setup.dt, setup.lambda);
    const [u, ut] = sampleInitialPair(setup.grid, setup.initial);
    solver.setState(u, ut, 0);
    return solver;
  }
  if (setup.kind === "kdv") {
    const solver = new KdvSolver(setup.grid, setup.dt, { dealias: setup.dealias });
    solver.setState(sampleReal(setup.grid, setup.initial), startTime(setup));
    return solver;
  }
  if (setup.kind === "linear") {
    const solver = new LinearDispersive(setup.grid, setup.omega, setup.dt);
    solver.setState(sampleField(setup.grid, setup.initial), 0);
    return solver;
  }
  const solver = new SchrodingerSplitStep(setup.grid, setup.equation, setup.dt);
  solver.setState(sampleField(setup.grid, setup.initial), 0);
  return solver;
}

/** 初期値 x ↦ [u, u_t] を格子点で標本化する */
export function sampleInitialPair(grid: Grid1D, f: (x: number) => readonly [number, number]): [Float64Array, Float64Array] {
  const x = gridPoints(grid);
  const u = new Float64Array(grid.n);
  const ut = new Float64Array(grid.n);
  for (let j = 0; j < grid.n; j++) [u[j], ut[j]] = f(x[j]!);
  return [u, ut];
}

/** 実数値の関数を格子点で標本化する */
export function sampleReal(grid: Grid1D, f: (x: number) => number): Float64Array {
  return gridPoints(grid).map(f);
}

/** 厳密解を時刻 t で標本化する（厳密解が無ければ undefined。実数値の方程式では虚部を 0 にする） */
export function sampleExact(setup: SimSetup, t: number): ComplexField | undefined {
  // 非線形 Klein–Gordon には厳密解を持たせない（線形の解の破線は Worker が FreeKleinGordon で求める）
  if (setup.kind === "fput" || setup.kind === "klein-gordon") return undefined;
  if (setup.kind === "kdv" || setup.kind === "sine-gordon") {
    const exact = setup.exact;
    if (!exact) return undefined;
    return { re: sampleReal(setup.grid, (x) => exact(x, t)), im: new Float64Array(setup.grid.n) };
  }
  if (setup.kind === "nls2d") {
    const exact2 = setup.exact;
    if (!exact2) return undefined;
    return sampleField(setup.grid, (x) => exact2(x, 0, t));
  }
  const exact = setup.exact;
  if (!exact) return undefined;
  return sampleField(setup.grid, (x) => exact(x, t));
}
