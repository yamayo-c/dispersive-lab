import { describe, expect, it } from "vitest";
import { kleinGordonEnergy, relativeDrift } from "../../../lib/conserved";
import { createSolver, sampleInitialPair, type KleinGordonSetup } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";
import { FreeKleinGordon } from "../../../solvers/kleinGordon";
import presets from "./presets";
import sim, { DT, LENGTH, N, T_END } from "./sim";
import { amplitudeAbs, analyzePhase, FIT_FROM, linearAtOrigin, originIndex, runAtOrigin } from "./phase";

/**
 * 立方 NLKG u_tt − u_xx + u = λu³ の小さい解の検証。
 *
 * 理論（Delort 2001、Lindblad–Soffer 2005）: u ≈ ρ^{−1/2} A cos(ρ − (3λ/8)A² log ρ + θ)、ρ = √(t² − x²)。
 * x = 0 では B(t) = √t (u − i u_t) e^{−it} の大きさが一定で、arg(B_λ/B₀) の log t に対する傾きが −(3λ/8)|B_λ|²。
 */

type Params = { eps: number; lambda: number; view?: number };

const setupOf = (p: Params): KleinGordonSetup => sim.setup({ view: 1, ...p });

/** 1 時間単位ごとに記録して位相を解析する（同じ設定は 1 回だけ計算する） */
const cache = new Map<string, ReturnType<typeof analyzePhase>>();
function analysis(p: Params, override: Partial<KleinGordonSetup> = {}): ReturnType<typeof analyzePhase> {
  const key = JSON.stringify([p.eps, p.lambda, override.dt ?? DT, override.grid ?? null]);
  let a = cache.get(key);
  if (!a) {
    const setup = { ...setupOf(p), ...override };
    a = analyzePhase(setup, Math.round(1 / setup.dt));
    cache.set(key, a);
  }
  return a;
}

/** 時刻 t（記録した時刻のどれか）での値 */
function valueAt(a: { t: number[] }, values: readonly number[], t: number): number {
  const i = a.t.findIndex((s) => Math.abs(s - t) < 1e-6);
  if (i < 0) throw new Error(`t = ${t} を記録していない`);
  return values[i]!;
}

const fmt = (v: number) => v.toFixed(5);

describe("立方 NLKG の小さい解: t^{−1/2} の減衰と対数の位相補正", () => {
  it("[厳密解] 既定（ε = 0.7）で、位相のずれ arg(B_λ/B₀) の log t に対する傾き（t ∈ [100, 400]）が理論値 −(3λ/8)|B_λ|² と 2% 以内（λ = ±1）", () => {
    for (const lambda of [1, -1]) {
      const a = analysis({ eps: 0.7, lambda });
      const rel = Math.abs(a.fit.slope / a.theory - 1);
      console.info(
        `ε = 0.7, λ = ${lambda}: 傾き ${fmt(a.fit.slope)}、理論値 ${fmt(a.theory)}（|B|² = ${a.abs2.toFixed(4)}）、相対誤差 ${(rel * 100).toFixed(3)}%`,
      );
      expect(Math.sign(a.fit.slope)).toBe(-lambda);
      expect(rel).toBeLessThan(0.02);
    }
  });

  it("[厳密解] パラメータの範囲の四隅（ε = 0.2, 0.8、λ = ±1）でも、傾きが理論値と 2% 以内", () => {
    for (const eps of [0.2, 0.8]) {
      for (const lambda of [1, -1]) {
        const a = analysis({ eps, lambda });
        const rel = Math.abs(a.fit.slope / a.theory - 1);
        console.info(`ε = ${eps}, λ = ${lambda}: 傾き ${fmt(a.fit.slope)}、理論値 ${fmt(a.theory)}、相対誤差 ${(rel * 100).toFixed(3)}%`);
        expect(Math.sign(a.fit.slope)).toBe(-lambda);
        expect(rel).toBeLessThan(0.02);
      }
    }
  });

  it("[厳密解] 振幅は線形と同じく t^{−1/2} で減る: t ∈ [100, 400] で |B_λ(t)| = √t·|u − i u_t| の変動が 2% 未満（ε = 0.2, 0.7, 0.8、λ = ±1）", () => {
    for (const eps of [0.2, 0.7, 0.8]) {
      for (const lambda of [1, -1]) {
        const a = analysis({ eps, lambda });
        const late = a.abs.filter((_, i) => a.t[i]! >= FIT_FROM);
        const spread = Math.max(...late) / Math.min(...late) - 1;
        console.info(`ε = ${eps}, λ = ${lambda}: |B| は ${Math.min(...late).toFixed(4)}〜${Math.max(...late).toFixed(4)}（変動 ${(spread * 100).toFixed(2)}%）`);
        expect(spread).toBeLessThan(0.02);
      }
    }
  });

  it("[厳密解] λ = 0 では、ページの格子と刻みで計算した解が線形 Klein–Gordon の厳密な解（Fourier 乗数）と t = 400 で 1e-10 以内で一致し、|B₀(400)| が停留位相の値 ε と 0.5% 以内", () => {
    const setup = setupOf({ eps: 0.7, lambda: 0 });
    const solver = createSolver(setup);
    solver.step(Math.round(T_END / DT));
    const [u0, u1] = sampleInitialPair(setup.grid, setup.initial);
    const ref = new FreeKleinGordon(setup.grid, u0, u1).values(solver.t);
    const u = solver.values();
    let err = 0;
    for (let j = 0; j < setup.grid.n; j++) err = Math.max(err, Math.abs(u[j]! - ref[j]!));
    const lin = linearAtOrigin(setup, [T_END]);
    const b0 = amplitudeAbs(lin)[0]!;
    console.info(`λ = 0: 厳密な解との最大の差 ${err.toExponential(2)}、|B₀(400)| = ${b0.toFixed(5)}（ε = 0.7、比 ${(b0 / 0.7).toFixed(5)}）`);
    expect(err).toBeLessThan(1e-10);
    expect(Math.abs(b0 / 0.7 - 1)).toBeLessThan(0.005);
  });

  it("[保存量] エネルギー E = ∫(u_t²/2 + u_x²/2 + u²/2 − λu⁴/4) dx の相対変化が、t ≤ 400 のすべての時刻で 1e-4 未満（ε = 0.7, 0.8、λ = ±1）", () => {
    for (const eps of [0.7, 0.8]) {
      for (const lambda of [1, -1]) {
        const setup = setupOf({ eps, lambda });
        const solver = createSolver(setup);
        const e0 = kleinGordonEnergy(setup.grid, solver.values(), solver.velocity(), lambda);
        let worst = 0;
        for (let s = 0; s < Math.round(T_END / DT); s += 50) {
          solver.step(50);
          worst = Math.max(worst, relativeDrift(kleinGordonEnergy(setup.grid, solver.values(), solver.velocity(), lambda), e0));
        }
        console.info(`ε = ${eps}, λ = ${lambda}: E = ${e0.toFixed(6)}、相対変化の最大 ${worst.toExponential(2)}`);
        expect(worst).toBeLessThan(1e-4);
      }
    }
  });

  it("[収束] 時間刻み 0.2 → 0.1 → 0.05 で、x = 0 の u(t, 0) の履歴（t ≤ 400）の差が 1/10 以下に縮む（4 次なので 1/16 が目安）", () => {
    const histories = [0.2, 0.1, 0.05].map((dt) => runAtOrigin({ ...setupOf({ eps: 0.7, lambda: 1 }), dt }, Math.round(1 / dt)));
    const diff = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
    const d1 = diff(histories[0]!.u, histories[1]!.u);
    const d2 = diff(histories[1]!.u, histories[2]!.u);
    console.info(`u(t, 0) の履歴の差: dt 0.2 と 0.1 で ${d1.toExponential(2)}、0.1 と 0.05 で ${d2.toExponential(2)}（比 ${(d1 / d2).toFixed(1)}）`);
    expect(d1 / d2).toBeGreaterThan(10);
    expect(d2).toBeLessThan(1e-5);
  });

  it("[収束] 時間刻みを半分（0.05）、格子点を半分（N = 2048）にしても、位相の傾きはページの値と相対 1e-3 以内で、理論値と 2% 以内", () => {
    for (const lambda of [1, -1]) {
      const page = analysis({ eps: 0.7, lambda });
      const variants: [string, ReturnType<typeof analyzePhase>][] = [
        ["dt = 0.05", analysis({ eps: 0.7, lambda }, { dt: DT / 2 })],
        ["N = 2048", analysis({ eps: 0.7, lambda }, { grid: makeGrid(N / 2, LENGTH) })],
      ];
      for (const [name, a] of variants) {
        const rel = Math.abs(a.fit.slope / page.fit.slope - 1);
        console.info(`λ = ${lambda}, ${name}: 傾き ${fmt(a.fit.slope)}（ページ ${fmt(page.fit.slope)}、差 ${rel.toExponential(2)}）、理論値 ${fmt(a.theory)}`);
        expect(rel).toBeLessThan(1e-3);
        expect(Math.abs(a.fit.slope / a.theory - 1)).toBeLessThan(0.02);
      }
    }
  });

  it("[収束] 区間を半分（L = 512、同じ dx）にしても x = 0 の u(t, 0) は t ≤ 400 で 1e-8 以内で同じ（周期境界で回り込んだ波は届いていない）", () => {
    const page = runAtOrigin(setupOf({ eps: 0.7, lambda: 1 }), 10);
    const half = runAtOrigin({ ...setupOf({ eps: 0.7, lambda: 1 }), grid: makeGrid(N / 2, LENGTH / 2) }, 10);
    const d = Math.max(...page.u.map((v, i) => Math.abs(v - half.u[i]!)));
    console.info(`L = 1024 と 512 の u(t, 0) の差の最大 ${d.toExponential(2)}`);
    expect(d).toBeLessThan(1e-8);
  });

  it("x = 0 は格子点で、表示の範囲 |x| ≤ 200 と測定点には t ≤ 400 で回り込んだ波が届かない（1024 − 200 > 400）", () => {
    const setup = setupOf({ eps: 0.7, lambda: 1 });
    expect(setup.grid.xMin + originIndex(setup) * (setup.grid.length / setup.grid.n)).toBe(0);
    const [lo, hi] = setup.xRange!;
    expect(setup.grid.length - Math.max(-lo, hi)).toBeGreaterThan(setup.tEnd);
  });

  const preset = (label: string) => {
    const p = presets.find((q) => q.label === label);
    if (!p) throw new Error(`やってみる「${label}」が無い`);
    return { eps: p.params.eps ?? 0.7, lambda: p.params.lambda ?? 1, view: p.params.view ?? 1 };
  };

  it("[やってみる] 強まる側 λ = −1: t = 400 で位相が約 1.1 rad 進む（λ = +1 では約 1.2 rad 遅れる）", () => {
    const p = preset("強まる側 λ = −1");
    const minus = analysis(p);
    const plus = analysis({ eps: p.eps, lambda: 1 });
    const pm = minus.phase.at(-1)!;
    const pp = plus.phase.at(-1)!;
    console.info(`t = 400 の位相のずれ: λ = −1 で ${pm.toFixed(4)}、λ = +1 で ${pp.toFixed(4)}`);
    expect(pm).toBeGreaterThan(1.05);
    expect(pm).toBeLessThan(1.15);
    expect(pp).toBeGreaterThan(-1.25);
    expect(pp).toBeLessThan(-1.15);
  });

  it("[やってみる] 振幅を半分に: ε = 0.35 では t = 400 の位相の遅れが約 0.30 rad で、ε = 0.7 の約 1/4", () => {
    const p = preset("振幅を半分に");
    const half = analysis(p);
    const full = analysis({ eps: 0.7, lambda: p.lambda });
    const ph = half.phase.at(-1)!;
    const ratio = ph / full.phase.at(-1)!;
    console.info(`t = 400 の位相のずれ: ε = 0.35 で ${ph.toFixed(4)}、ε = 0.7 との比 ${ratio.toFixed(4)}`);
    expect(ph).toBeGreaterThan(-0.32);
    expect(ph).toBeLessThan(-0.28);
    expect(ratio).toBeGreaterThan(0.22);
    expect(ratio).toBeLessThan(0.27);
  });

  it("[やってみる] u のまま見る: 縦軸は u そのもので、x = 0 の振れ幅 |B|/√t は t = 100 で約 0.072、t = 400 で約 0.036", () => {
    const p = preset("u のまま見る");
    expect(setupOf(p).displayScale).toBeUndefined();
    const a = analysis(p);
    const at100 = valueAt(a, a.abs, 100) / 10;
    const at400 = valueAt(a, a.abs, 400) / 20;
    console.info(`x = 0 の振れ幅: t = 100 で ${at100.toFixed(4)}、t = 400 で ${at400.toFixed(4)}（比 ${(at100 / at400).toFixed(3)}）`);
    expect(Math.abs(at100 / 0.072 - 1)).toBeLessThan(0.03);
    expect(Math.abs(at400 / 0.036 - 1)).toBeLessThan(0.03);
    expect(Math.abs(at100 / at400 - 2)).toBeLessThan(0.04);
  });
});
