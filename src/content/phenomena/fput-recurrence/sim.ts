import { defineSim, type FputSetup } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * Fermi–Pasta–Ulam–Tsingou の α 格子（両端固定）
 *
 *     ẍ_j = V'(x_{j+1} − x_j) − V'(x_j − x_{j−1}),   x_0 = x_N = 0,   V(r) = r²/2 + (α/3) r³
 *
 * に、いちばん低い基準モード x_j = A sin(πj/N)（p_j = 0）を入れて、モードのあいだでエネルギーがどう移るかを見る。
 * 既定値（N = 32・α = 0.25・A = 1）は 1955 年の Los Alamos の報告の設定（動く質点 31 個）。
 * 時間積分は velocity Verlet（src/solvers/fput.ts）。
 */
export const DT = 0.05;
export const T_END = 16000;
/** 1 コマで進める時間 10（200 ステップ）。最後まで 1600 コマ */
const STEPS_PER_FRAME = 200;

export const VIEWS = ["モードのエネルギー", "変位"] as const;
export const VIEW_MODES = 0;
export const VIEW_DISPLACEMENT = 1;

/** 最も低い振動数 ω₁ = 2 sin(π/(2N)) と周期 T₁ = 2π/ω₁ */
export function omega1(N: number): number {
  return 2 * Math.sin(Math.PI / (2 * N));
}
export function period1(N: number): number {
  return (2 * Math.PI) / omega1(N);
}

export default defineSim<FputSetup>({
  params: [
    {
      key: "alpha",
      label: "非線形の強さ α",
      min: 0,
      max: 0.5,
      step: 0.025,
      default: 0.25,
      description: "ばねの力 r + αr² の 2 次の係数。α = 0 なら線形のばねで、モードどうしはエネルギーをやりとりしない",
    },
    {
      key: "a",
      label: "振幅 A",
      min: 0.5,
      max: 2,
      step: 0.25,
      default: 1,
      description: "初期の変位 A sin(πj/N) の高さ。動きは α と A の積 αA だけで決まる",
    },
    {
      key: "n",
      label: "区間の数 N",
      min: 4,
      max: 6,
      step: 1,
      default: 5,
      format: (v) => String(2 ** v),
      description: "質点は両端を除く N − 1 個（N = 32 で 31 個）",
    },
    {
      key: "view",
      label: "表示",
      min: 0,
      max: 1,
      step: 1,
      default: VIEW_MODES,
      format: (v) => VIEWS[v] ?? String(v),
      description: "モードのエネルギー: 横軸がモードの番号 k、縦軸が全体に占める割合 Eₖ/ΣE。変位: 横軸が質点の番号 j、縦軸が変位 xⱼ",
    },
  ],
  setup: (p) => {
    const N = 2 ** p.n!;
    const A = p.a!;
    const modes = p.view !== VIEW_DISPLACEMENT;
    return {
      kind: "fput",
      grid: makeGrid(N, N, 0),
      alpha: p.alpha!,
      view: modes ? "modes" : "displacement",
      dt: DT,
      stepsPerFrame: STEPS_PER_FRAME,
      tEnd: T_END,
      initial: (j) => [A * Math.sin((Math.PI * j) / N), 0],
      // モードの割合は 0〜1。低いモード（k = 1 … 8）だけを見せる（既定値では t ≤ 10000 で k > 8 の割合の和は 0.01 未満。verify.test.ts）
      yRange: modes ? [0, 1.05] : undefined,
      xRange: modes ? [0.5, 8.5] : undefined,
    };
  },
});
