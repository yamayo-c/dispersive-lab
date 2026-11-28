import { describe, expect, it } from "vitest";
import { FrameHistory } from "../../../components/frameHistory";
import { mass, relativeDrift } from "../../../lib/conserved";
import { linearGaussianWidth } from "../../../lib/exact";
import { relativeL2Error } from "../../../lib/norms";
import { createSolver, defaultParams, sampleExact, totalSteps, type SchrodingerSetup } from "../../../lib/simulation";
import { presetValues } from "../../../site/presets";
import { gridPoints, gridSpacing, type ComplexField } from "../../../solvers/grid";
import { runSpacetime } from "../../../viz/runSpacetime";
import { READING_ROWS, READING_COLS } from "../../../components/readingRun";
import presets from "./presets";
import sim, { ALPHA, CENTER, KEEP, LENGTH, SPREAD, T_END } from "./sim";

/** ページと同じ設定（時間刻み・格子点の数は変えられる） */
function setupOf(params: Record<string, number>, opts: { dtFactor?: number; n?: number } = {}): SchrodingerSetup {
  const base = sim.setup({ ...defaultParams(sim), ...params }) as SchrodingerSetup;
  return { ...base, dt: base.dt * (opts.dtFactor ?? 1), grid: { ...base.grid, n: opts.n ?? base.grid.n } };
}

/** 時刻 times（dt の整数倍）ごとの解 */
function runAt(setup: SchrodingerSetup, times: readonly number[]) {
  const solver = createSolver(setup);
  const u0 = solver.snapshot();
  const out: { t: number; u: ComplexField }[] = [];
  let done = 0;
  for (const t of times) {
    const target = Math.round(t / setup.dt);
    solver.step(target - done);
    done = target;
    out.push({ t: solver.t, u: solver.snapshot() });
  }
  return { u0, out };
}

function runToEnd(setup: SchrodingerSetup) {
  const solver = createSolver(setup);
  const u0 = solver.snapshot();
  solver.step(totalSteps(setup));
  return { t: solver.t, u0, u: solver.snapshot() };
}

const abs = (u: ComplexField, j: number) => {
  const n = u.re.length;
  const k = ((j % n) + n) % n;
  return Math.hypot(u.re[k]!, u.im[k]!);
};

/** |u| の最大の位置（両隣との 2 次補間）と高さ */
function peak(setup: SchrodingerSetup, u: ComplexField) {
  const x = gridPoints(setup.grid);
  const dx = gridSpacing(setup.grid);
  let jm = 0;
  for (let j = 1; j < x.length; j++) if (abs(u, j) > abs(u, jm)) jm = j;
  const [a, b, c] = [abs(u, jm - 1), abs(u, jm), abs(u, jm + 1)];
  const shift = (0.5 * (a - c)) / (a - 2 * b + c);
  return { x: x[jm]! + shift * dx, height: b };
}

/** |u| の半値全幅（最大の点から左右へたどり、最大の半分を切る点を線形補間で求める。周期的に） */
function halfMaxWidth(setup: SchrodingerSetup, u: ComplexField): number {
  const n = u.re.length;
  const dx = gridSpacing(setup.grid);
  let jm = 0;
  for (let j = 1; j < n; j++) if (abs(u, j) > abs(u, jm)) jm = j;
  const half = abs(u, jm) / 2;
  const side = (dir: 1 | -1) => {
    let j = jm;
    while (abs(u, j + dir) >= half) j += dir;
    return (j - jm + (dir * (abs(u, j) - half)) / (abs(u, j) - abs(u, j + dir))) * dx;
  };
  return side(1) - side(-1);
}

/** 周期 L での 2 点の距離 */
function periodicDistance(x: number, y: number): number {
  const d = Math.abs(x - y) % LENGTH;
  return Math.min(d, LENGTH - d);
}

const TIMES = [1, 2, 3, 4, 5, 6, 7, 8];
const SPEEDS = [-1.5, 0, 1, 1.5];

describe("時空図の読み方: 形を保つ山（NLS の 1 ソリトン）", () => {
  it("[厳密解] 既定のパラメータと速さの範囲の端で、t = 8 の数値解が厳密解と一致する", () => {
    for (const v of SPEEDS) {
      const setup = setupOf({ wave: KEEP, v });
      const r = runToEnd(setup);
      const err = relativeL2Error(setup.grid, r.u, sampleExact(setup, r.t)!);
      console.info(`reading-spacetime ソリトン v = ${v}: t = 8 の相対 L² 誤差 = ${err.toExponential(3)}`);
      expect(err, `v = ${v}`).toBeLessThan(1e-3);
    }
  });

  it("[厳密解] 各時刻の |u| の最大の位置が x₀ + vt（時空図の直線）に乗り、高さが 1 のまま", () => {
    let worstX = 0;
    let worstH = 0;
    for (const v of SPEEDS) {
      const setup = setupOf({ wave: KEEP, v });
      for (const { t, u } of runAt(setup, TIMES).out) {
        const p = peak(setup, u);
        worstX = Math.max(worstX, periodicDistance(p.x, CENTER + v * t));
        worstH = Math.max(worstH, Math.abs(p.height - 1));
      }
    }
    console.info(`reading-spacetime ソリトン: 最大の位置のずれ ≤ ${worstX.toExponential(2)}、高さのずれ ≤ ${worstH.toExponential(2)}`);
    expect(worstX).toBeLessThan(1e-3);
    expect(worstH).toBeLessThan(5e-3);
  });

  it("[収束] 時間刻みを半分にすると厳密解との誤差がおよそ 1/4 になり（2 次の方法）、格子点を半分（N = 512）にしても最大の位置と高さの結論は変わらない", () => {
    const params = defaultParams(sim);
    const errOf = (s: SchrodingerSetup) => {
      const r = runToEnd(s);
      return relativeL2Error(s.grid, r.u, sampleExact(s, r.t)!);
    };
    const e1 = errOf(setupOf(params));
    const e2 = errOf(setupOf(params, { dtFactor: 0.5 }));
    console.info(`reading-spacetime ソリトン: 誤差 Δt = ${e1.toExponential(3)}, Δt/2 = ${e2.toExponential(3)}, 比 ${(e1 / e2).toFixed(4)}`);
    expect(e1 / e2).toBeGreaterThan(3.6);
    expect(e1 / e2).toBeLessThan(4.4);

    const coarse = setupOf(params, { n: 512 });
    const r = runToEnd(coarse);
    const p = peak(coarse, r.u);
    expect(periodicDistance(p.x, CENTER + params.v! * T_END)).toBeLessThan(1e-3);
    expect(Math.abs(p.height - 1)).toBeLessThan(5e-3);
  });

  it("[保存量] 質量 ∫|u|² の相対変化が 1e-12 未満", () => {
    for (const v of SPEEDS) {
      const setup = setupOf({ wave: KEEP, v });
      const r = runToEnd(setup);
      const dm = relativeDrift(mass(setup.grid, r.u), mass(setup.grid, r.u0));
      expect(dm, `v = ${v}`).toBeLessThan(1e-12);
    }
  });
});

describe("時空図の読み方: 広がる波束（線形 Schrödinger の Gauss 波束）", () => {
  it("[厳密解] 速さの範囲の端でも、t = 8 の数値解が（周期化した）厳密解と一致する", () => {
    for (const v of SPEEDS) {
      const setup = setupOf({ wave: SPREAD, v });
      const r = runToEnd(setup);
      const err = relativeL2Error(setup.grid, r.u, sampleExact(setup, r.t)!);
      console.info(`reading-spacetime 波束 v = ${v}: t = 8 の相対 L² 誤差 = ${err.toExponential(3)}`);
      expect(err, `v = ${v}`).toBeLessThan(1e-10);
    }
  });

  it("[厳密解] 各時刻の |u| の半値幅が理論式 2√(2 ln 2)·(1 + 4t²)^{1/2} と一致し、中心が速さ v で進む", () => {
    let worstW = 0;
    let worstX = 0;
    for (const v of SPEEDS) {
      const setup = setupOf({ wave: SPREAD, v });
      for (const { t, u } of runAt(setup, TIMES).out) {
        const w = halfMaxWidth(setup, u);
        const theory = 2 * Math.sqrt(2 * Math.LN2) * linearGaussianWidth(1, ALPHA, t);
        worstW = Math.max(worstW, Math.abs(w - theory) / theory);
        worstX = Math.max(worstX, periodicDistance(peak(setup, u).x, CENTER + v * t));
      }
    }
    console.info(`reading-spacetime 波束: 半値幅の相対誤差 ≤ ${worstW.toExponential(2)}、中心のずれ ≤ ${worstX.toExponential(2)}`);
    expect(worstW).toBeLessThan(1e-3);
    expect(worstX).toBeLessThan(1e-3);
  });

  it("[収束] 格子点を半分（N = 512）にしても、厳密解との誤差は 1e-10 未満のまま", () => {
    const setup = setupOf({ wave: SPREAD, v: 1.5 }, { n: 512 });
    const r = runToEnd(setup);
    const err = relativeL2Error(setup.grid, r.u, sampleExact(setup, r.t)!);
    console.info(`reading-spacetime 波束 N = 512: 相対 L² 誤差 = ${err.toExponential(3)}`);
    expect(err).toBeLessThan(1e-10);
  });

  it("[保存量] 質量 ∫|u|² の相対変化が 1e-12 未満", () => {
    for (const v of SPEEDS) {
      const setup = setupOf({ wave: SPREAD, v });
      const r = runToEnd(setup);
      expect(relativeDrift(mass(setup.grid, r.u), mass(setup.grid, r.u0)), `v = ${v}`).toBeLessThan(1e-12);
    }
  });
});

describe("時空図の読み方: 時空図の横の一列 = その時刻の波形", () => {
  it("[厳密解] 時空図（ベンチの帯・一覧のサムネイル・ページの図と同じラスタ）の各行の明るさの値が、その行の時刻の厳密解の |u| と一致する", () => {
    let worst = 0;
    for (const wave of [KEEP, SPREAD]) {
      const setup = setupOf({ wave, v: 1 });
      const st = runSpacetime(setup, READING_COLS, READING_ROWS);
      for (let y = 0; y < st.height; y += 20) {
        const t = st.timeOf(y);
        for (let c = 0; c < st.width; c += 7) {
          const [re, im] = setup.exact!(st.xOf(c), t);
          worst = Math.max(worst, Math.abs(st.sample(c, y)!.value - Math.hypot(re, im)));
        }
      }
    }
    // 格子点の間の線形補間（Δx ≈ 0.098）と Float32 の丸めの分だけずれる
    console.info(`reading-spacetime: 時空図の値と厳密解の |u| の差 ≤ ${worst.toExponential(2)}`);
    expect(worst).toBeLessThan(3e-3);
  });

  it("[厳密解] ベンチの帯で選んだ時刻に出す波形は、その時刻まで solver を回した解そのもの（間引いた履歴でも、別の時刻のコマを出さない）", () => {
    const setup = setupOf({ wave: SPREAD, v: 1 });
    const solver = createSolver(setup);
    const total = totalSteps(setup);
    // 上限を小さくして間引きを起こす（1 コマ = 1024 点 × 2 本 × 4 バイト = 8 KiB。上限 64 KiB で 8 コマまで）
    const history = new FrameHistory(64 * 1024);
    const steps = setup.stepsPerFrame;
    for (let k = 0; k <= total; k += steps) {
      if (k > 0) solver.step(steps);
      const u = solver.snapshot();
      history.push({ t: solver.t, re: u.re, im: u.im, stats: [], done: k + steps > total });
    }
    let worst = 0;
    for (const want of [0.3, 2.5, 4, 6.1, 7.9]) {
      const f = history.nearest(want)!;
      const ex = sampleExact(setup, f.t)!;
      for (let j = 0; j < setup.grid.n; j++) worst = Math.max(worst, Math.abs(f.re[j]! - ex.re[j]!), Math.abs(f.im[j]! - ex.im[j]!));
    }
    console.info(`reading-spacetime: 履歴のコマとその時刻の厳密解の差 ≤ ${worst.toExponential(2)}`);
    // Float32 で持つので 1e-7 程度
    expect(worst).toBeLessThan(1e-6);
  });
});

const preset = (label: string) => presets.find((p) => p.label === label)!;

describe("やってみる", () => {
  it("[やってみる] 止まった山: v = 0 では t = 8 まで、|u| の最大の位置が x = 0 から動かず、高さが 1 のまま、|u| の形が初めと同じ", () => {
    const setup = setupOf(presetValues(preset("止まった山"), defaultParams(sim)));
    const { u0, out } = runAt(setup, TIMES);
    let worstShape = 0;
    for (const { u } of out) {
      const p = peak(setup, u);
      expect(Math.abs(p.x - CENTER)).toBeLessThan(1e-6);
      expect(Math.abs(p.height - 1)).toBeLessThan(5e-3);
      for (let j = 0; j < setup.grid.n; j++) worstShape = Math.max(worstShape, Math.abs(abs(u, j) - abs(u0, j)));
    }
    console.info(`reading-spacetime 止まった山: |u| の形の変化 ≤ ${worstShape.toExponential(2)}`);
    expect(worstShape).toBeLessThan(5e-3);
  });

  it("[やってみる] 動く山: v = 1 では t = 8 の |u| の最大の位置が x = 8（ずれ 1e-3 未満）で、高さが 1 のまま", () => {
    const setup = setupOf(presetValues(preset("動く山"), defaultParams(sim)));
    const r = runToEnd(setup);
    const p = peak(setup, r.u);
    console.info(`reading-spacetime 動く山: t = 8 の最大の位置 ${p.x.toFixed(6)}、高さ ${p.height.toFixed(6)}`);
    expect(Math.abs(p.x - 8)).toBeLessThan(1e-3);
    expect(Math.abs(p.height - 1)).toBeLessThan(5e-3);
  });

  it("[やってみる] 広がる波束: t = 8 の半値幅が t = 4 の 1.9〜2.1 倍で、t = 8 の高さが初めの 0.24〜0.26 倍", () => {
    const setup = setupOf(presetValues(preset("広がる波束"), defaultParams(sim)));
    const { u0, out } = runAt(setup, [4, 8]);
    const ratio = halfMaxWidth(setup, out[1]!.u) / halfMaxWidth(setup, out[0]!.u);
    const h = peak(setup, out[1]!.u).height / peak(setup, u0).height;
    console.info(`reading-spacetime 広がる波束: 半値幅の比 ${ratio.toFixed(4)}、t = 8 の高さの比 ${h.toFixed(4)}`);
    expect(ratio).toBeGreaterThan(1.9);
    expect(ratio).toBeLessThan(2.1);
    expect(h).toBeGreaterThan(0.24);
    expect(h).toBeLessThan(0.26);
  });
});
