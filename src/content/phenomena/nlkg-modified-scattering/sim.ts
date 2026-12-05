import { defineSim, type KleinGordonSetup } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * 立方の非線形 Klein–Gordon 方程式 u_tt − u_xx + u = λu³ を、小さい初期値 u₀ = ε e^{−x²/2}、u_t(0) = 0 から t = 400 まで解く。
 *
 * - 区間の長さ L = 1024（[−512, 512)）。波は光速 1 より遅いので、t ≤ 400 では周期境界で回り込んだ波は表示の範囲
 *   |x| ≤ 200 に届かない（届くには 1024 − 200 = 824 進む必要がある）。x = 0 の測定も同じ。
 * - 格子点 N = 4096（dx = 0.25）。初期値の Fourier 係数は e^{−k²/2} で、u³ の帯域（e^{−k²/6} 程度）も Nyquist 波数 4π で 1e-11 以下。
 * - 時間刻み 0.1（4 次の分割法。verify.test.ts で刻みを半分にした比較をする）。
 * - 線グラフ・時空図には √⟨t⟩ u（⟨t⟩ = √(1 + t²)）を出す。解は t^{−1/2} で減るので、u のままでは後の時刻の形が見えない。
 */
export const LENGTH = 1024;
export const N = 4096;
export const DT = 0.1;
export const T_END = 400;
/** 描画 1 回で進めるステップ数（0.5 ごとに 1 コマ。x = 0 の振動の周期 2π に 12 コマ以上） */
const STEPS_PER_FRAME = 5;

export const LAMBDA_NAMES: Record<number, string> = { [-1]: "−1（強まる）", 0: "0（線形）", 1: "+1（弱まる）" };
export const VIEW_NAMES = ["u", "√⟨t⟩ u"] as const;

/** 表示の倍率 √⟨t⟩ = (1 + t²)^{1/4} */
export function scaleFactor(t: number): number {
  return Math.sqrt(Math.sqrt(1 + t * t));
}

export default defineSim({
  params: [
    {
      key: "eps",
      label: "振幅 ε",
      min: 0.2,
      max: 0.8,
      step: 0.05,
      default: 0.7,
      description: "初期値 u₀ = ε e^{−x²/2}（u_t(0) = 0）。位相のずれの速さは ε² にほぼ比例する",
    },
    {
      key: "lambda",
      label: "非線形項 λ",
      min: -1,
      max: 1,
      step: 1,
      default: 1,
      format: (v) => LAMBDA_NAMES[v] ?? String(v),
      description: "u_tt − u_xx + u = λu³ の λ。+1 は振幅が大きいほど復元力が弱まり、−1 は強まる。0 は線形 Klein–Gordon",
    },
    {
      key: "view",
      label: "縦軸",
      min: 0,
      max: 1,
      step: 1,
      default: 1,
      format: (v) => VIEW_NAMES[v] ?? String(v),
      description: "√⟨t⟩ u は t^{−1/2} の減衰を打ち消して、後の時刻の形を見せる（⟨t⟩ = √(1 + t²)）",
    },
  ],
  setup(p): KleinGordonSetup {
    const eps = p.eps ?? 0.7;
    const lambda = Math.round(p.lambda ?? 1);
    const scaled = Math.round(p.view ?? 1) === 1;
    return {
      kind: "klein-gordon",
      grid: makeGrid(N, LENGTH),
      lambda,
      dt: DT,
      stepsPerFrame: STEPS_PER_FRAME,
      tEnd: T_END,
      initial: (x) => [eps * Math.exp((-x * x) / 2), 0],
      // λ = 0 では解そのものが線形の解なので、破線は重ねない
      linearReference: lambda !== 0,
      displayScale: scaled ? { label: "√⟨t⟩ u", column: "scaled_u", factor: scaleFactor } : undefined,
      xRange: [-200, 200],
      yRange: scaled ? [-1.4 * eps, 1.4 * eps] : [-1.15 * eps, 1.15 * eps],
    };
  },
});
