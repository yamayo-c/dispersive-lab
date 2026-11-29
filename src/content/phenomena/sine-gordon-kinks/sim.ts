import { sgBreather, sgKinkAntikink, sgKinkKink } from "../../../lib/exact";
import { defineSim, type Marker, type SineGordonSetup } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * sine-Gordon 方程式 u_tt − u_xx + sin u = 0 の厳密解 3 種類（キンク–反キンク・キンク–キンク・ブリーザー）を
 * 初期値にして、解の時刻どおりに進める。
 *
 * - 衝突（種類 0・1）: 解の時刻 t = −T から T まで。T = ⌈10/v⌉ で、衝突の前後で 2 つの中心は |x| ≈ 10 + ln(1/v)/γ にある
 *   （区間の端 ±40 まで 27 以上あり、端での u の値は 1e-11 より小さい。v = 0.1 で 3e-12）。
 * - ブリーザー（種類 2）: t = 0（u ≡ 0）から 4 周期 8π/ω まで。幅は 1/√(1 − ω²) で、ω ≤ 0.9 なら区間の端での裾
 *   e^{−√(1−ω²)·40} は 3e-8 以下（ω = 0.95 では 4e-6 になり、周期境界の影響が誤差に出るので範囲に入れない）。
 */
export const LENGTH = 80;
export const N = 1024;
/** 時間刻みの目安（ブリーザーでは 4 周期がちょうど割り切れるよう少し変える） */
export const DT = 0.02;
/** 再生にかけるコマ数の目安 */
const FRAMES = 480;

export const TYPES = ["キンク–反キンク", "キンク–キンク", "ブリーザー"] as const;
export const KINK_ANTIKINK = 0;
export const KINK_KINK = 1;
export const BREATHER = 2;

export function gammaOf(v: number): number {
  return 1 / Math.sqrt(1 - v * v);
}

/** 衝突を計算する時間の半分 T（t ∈ [−T, T]） */
export function halfSpan(v: number): number {
  return Math.ceil(10 / v - 1e-9);
}


/** 遠く離れたときの中心のずれ δ = ln(1/v)/γ（中心は |x| ≈ v|t| + δ） */
export function offset(v: number): number {
  return Math.log(1 / v) / gammaOf(v);
}

/** 衝突による前へのずれ Δ = 2δ = 2√(1 − v²) ln(1/v) */
export function collisionShift(v: number): number {
  return 2 * offset(v);
}

/** キンク–キンクの最接近（t = 0）での中心 ±arsinh(1/v)/γ */
export function closestApproach(v: number): number {
  return Math.asinh(1 / v) / gammaOf(v);
}

/**
 * 衝突しなかった場合の位置（衝突前の軌跡 x = ±(v|t| + δ) をそのまま延ばした直線）。
 * 左から来るもの: x = vt − δ、右から来るもの: x = −vt + δ。
 */
export function freeTrajectories(v: number, t: number): { fromLeft: number; fromRight: number } {
  const d = offset(v);
  return { fromLeft: v * t - d, fromRight: -v * t + d };
}

export default defineSim({
  params: [
    {
      key: "type",
      label: "種類",
      min: 0,
      max: 2,
      step: 1,
      default: KINK_ANTIKINK,
      format: (v) => TYPES[v] ?? String(v),
      description: "キンク–反キンクはすれ違い、キンク–キンクははね返る。ブリーザーはその場で振動し続ける",
    },
    {
      key: "v",
      label: "速さ v（衝突）",
      min: 0.1,
      max: 0.9,
      step: 0.05,
      default: 0.5,
      description: "遠く離れたときの 2 つの速さ（光速 1 に対して）。遅いほど衝突によるずれが大きい",
    },
    {
      key: "omega",
      label: "振動数 ω（ブリーザー）",
      min: 0.1,
      max: 0.9,
      step: 0.05,
      default: 0.6,
      description: "周期 2π/ω、高さ 4 arctan(√(1 − ω²)/ω)。小さいほど高く、キンク–反キンクの組に近い",
    },
  ],
  setup(p): SineGordonSetup {
    const type = Math.round(p.type ?? KINK_ANTIKINK);
    if (type === BREATHER) {
      const omega = p.omega ?? 0.6;
      const tEnd = (8 * Math.PI) / omega;
      const steps = Math.round(tEnd / DT);
      const exact = (x: number, t: number) => sgBreather(omega, x, t);
      return {
        kind: "sine-gordon",
        grid: makeGrid(N, LENGTH),
        dt: tEnd / steps,
        stepsPerFrame: Math.max(1, Math.round(steps / FRAMES)),
        tEnd,
        initial: (x) => exact(x, 0),
        exact: (x, t) => exact(x, t)[0],
        yRange: [-2.2 * Math.PI, 2.2 * Math.PI],
      };
    }
    const v = p.v ?? 0.5;
    const T = halfSpan(v);
    const steps = Math.round((2 * T) / DT);
    const kk = type === KINK_KINK;
    const exact = (x: number, t: number) => (kk ? sgKinkKink(v, x, t) : sgKinkAntikink(v, x, t));
    return {
      kind: "sine-gordon",
      grid: makeGrid(N, LENGTH),
      winding: kk ? 2 : 0,
      dt: DT,
      stepsPerFrame: Math.max(1, Math.round(steps / FRAMES)),
      tStart: -T,
      tEnd: T,
      initial: (x) => exact(x, -T),
      exact: (x, t) => exact(x, t)[0],
      // キンク–キンクは同じ種類どうしで見分けがつかない（はね返ったとも、すれ違ったとも読める）ので、直線はキンク–反キンクだけに出す
      markers: kk
        ? undefined
        : (t): Marker[] => {
            const f = freeTrajectories(v, t);
            return [
              { x: f.fromLeft, label: "左から（衝突なし）" },
              { x: f.fromRight, label: "右から（衝突なし）" },
            ];
          },
      yRange: kk ? [-0.1 * Math.PI, 4.2 * Math.PI] : [-2.2 * Math.PI, 2.2 * Math.PI],
    };
  },
});
