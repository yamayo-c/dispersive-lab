import { describe, expect, it } from "vitest";
import { mass, relativeDrift, schrodingerEnergy, variance } from "../../../lib/conserved";
import { relativeL2Error } from "../../../lib/norms";
import { advance, createSolver, defaultParams, sampleExact, supNorm, totalSteps, type SchrodingerSetup } from "../../../lib/simulation";
import { FFT, wavenumbers } from "../../../solvers/fft";
import { sampleField } from "../../../solvers/grid";
import { presetValues } from "../../../site/presets";
import presets from "./presets";
import sim, {
  A_ENERGY,
  A_MASS,
  blowupSolution,
  gaussianEnergy,
  gaussianMass,
  gaussianVariance,
  groundState,
  MASS_Q,
  MOMENT_Q,
  STOP_AT,
  T_GAUSS,
  virialCheck,
  virialParabola,
} from "./sim";

/** ページの設定（格子点の数・時間刻み・打ち切りの高さは変えられる） */
function setupFor(params: Record<string, number>, opts: { n?: number; dt?: number; stopAt?: number | null } = {}): SchrodingerSetup {
  const base = sim.setup({ ...defaultParams(sim), ...params });
  const grid = { ...base.grid, n: opts.n ?? base.grid.n };
  return {
    ...base,
    grid,
    dt: opts.dt ?? base.dt,
    stopAt: opts.stopAt === null ? undefined : (opts.stopAt ?? base.stopAt),
    checks: [virialCheck(grid, params.mode ?? 0, params.a ?? 1.6)],
  };
}

interface Trace {
  setup: SchrodingerSetup;
  /** 止まった時刻 */
  t: number;
  stopped: boolean;
  /** 1 ステップごとの max|u| が level を初めて超えた時刻（隣のステップの間で線形補間）。超えなければ NaN */
  crossing: (level: number) => number;
  peakMax: number;
  peakFinal: number;
  /** max|u| < 4 の間と、止まるまでの全体での最大値 */
  massDrift: number;
  virialBefore4: number;
  virialAll: number;
  energyBefore4: number;
  energyAll: number;
}

/** 1 ステップずつ進め、max|u| と保存量・virial のずれを記録する（保存量は every ステップごと） */
function trace(setup: SchrodingerSetup, every = 25): Trace {
  const solver = createSolver(setup);
  const u0 = solver.snapshot();
  const m0 = mass(setup.grid, u0);
  const e0 = schrodingerEnergy(setup.grid, u0, setup.equation);
  const check = setup.checks![0]!;
  const total = totalSteps(setup);
  const ts: number[] = [0];
  const peaks: number[] = [supNorm(u0)];
  let massDrift = 0;
  let virialBefore4 = 0;
  let virialAll = 0;
  let energyBefore4 = 0;
  let energyAll = 0;
  let stopped = false;
  for (let s = 0; s < total && !stopped; s++) {
    stopped = advance(setup, solver, 1).stopped;
    const u = solver.snapshot();
    const peak = supNorm(u);
    ts.push(solver.t);
    peaks.push(peak);
    if ((s + 1) % every === 0 || stopped || s === total - 1) {
      const v = Math.abs(check.compute(u, solver.t));
      const e = relativeDrift(schrodingerEnergy(setup.grid, u, setup.equation), e0);
      massDrift = Math.max(massDrift, relativeDrift(mass(setup.grid, u), m0));
      virialAll = Math.max(virialAll, v);
      energyAll = Math.max(energyAll, e);
      if (peak < 4) {
        virialBefore4 = Math.max(virialBefore4, v);
        energyBefore4 = Math.max(energyBefore4, e);
      }
    }
  }
  const crossing = (level: number) => {
    for (let i = 1; i < peaks.length; i++) {
      if (peaks[i]! >= level) return ts[i - 1]! + ((level - peaks[i - 1]!) / (peaks[i]! - peaks[i - 1]!)) * (ts[i]! - ts[i - 1]!);
    }
    return Number.NaN;
  };
  return {
    setup,
    t: solver.t,
    stopped,
    crossing,
    peakMax: Math.max(...peaks),
    peakFinal: peaks[peaks.length - 1]!,
    massDrift,
    virialBefore4,
    virialAll,
    energyBefore4,
    energyAll,
  };
}

/** 厳密な爆発解（mode = 1）を時刻 times で厳密解と比べた相対 L² 誤差 */
function exactErrors(opts: { n?: number; dt?: number }, times: readonly number[]): number[] {
  const setup = setupFor({ mode: 1 }, opts);
  const solver = createSolver(setup);
  return times.map((t) => {
    solver.step(Math.round((t - solver.t) / setup.dt));
    return relativeL2Error(setup.grid, solver.snapshot(), sampleExact(setup, solver.t)!);
  });
}

const preset = (label: string) => {
  const p = presets.find((q) => q.label === label);
  if (!p) throw new Error(`プリセットが無い: ${label}`);
  return presetValues(p, defaultParams(sim));
};

describe("基底状態・閾値・厳密な爆発解", () => {
  it("[厳密解] Q(x) = (3 sech² 2x)^{1/4} が Q'' − Q + Q⁵ = 0 を満たし（Q'' はスペクトル微分。|x| ≤ 15 での残差の最大 1e-9 未満）、格子上で M[Q] = √3π/2、H[Q] = 0、∫x²Q² = √3π³/32 が 1e-12 以内", () => {
    const g = setupFor({ mode: 0 }).grid;
    const re = sampleField(g, (x) => [groundState(x), 0]).re;
    const qre = re.slice();
    const qim = new Float64Array(g.n);
    const fft = new FFT(g.n);
    fft.forward(qre, qim);
    const k = wavenumbers(g.n, g.length);
    for (let j = 0; j < g.n; j++) {
      qre[j] = -k[j]! * k[j]! * qre[j]!;
      qim[j] = -k[j]! * k[j]! * qim[j]!;
    }
    fft.inverse(qre, qim);
    // 区間の端では Q の周期的な延長の折れ目（|Q'| ≈ 4e-9）がスペクトル微分に出るので、|x| ≤ 15 で見る
    let res = 0;
    for (let j = 0; j < g.n; j++) {
      if (Math.abs(g.xMin + (j * g.length) / g.n) <= 15) res = Math.max(res, Math.abs(qre[j]! - re[j]! + re[j]! ** 5));
    }
    const setup = setupFor({ mode: 0 });
    const q = sampleField(setup.grid, (x) => [groundState(x), 0]);
    const m = mass(setup.grid, q);
    const e = schrodingerEnergy(setup.grid, q, setup.equation);
    const v = variance(setup.grid, q);
    console.info(`Q の残差 ${res.toExponential(2)}, M[Q] = ${m} (理論 ${MASS_Q}), H[Q] = ${e.toExponential(2)}, ∫x²Q² = ${v} (理論 ${MOMENT_Q})`);
    expect(res).toBeLessThan(1e-9);
    expect(relativeDrift(m, MASS_Q)).toBeLessThan(1e-12);
    expect(Math.abs(e)).toBeLessThan(1e-12);
    expect(relativeDrift(v, MOMENT_Q)).toBeLessThan(1e-12);
  });

  it("[厳密解] ガウス型の初期値の M・H・V(0) が解析的な値と 1e-12 以内で一致し、閾値 A = (3π/2)^{1/4}・(3√3)^{1/4} で M = M[Q]・H = 0 になる", () => {
    for (const a of [1, 1.6, 2.2]) {
      const setup = setupFor({ mode: 0, a });
      const u = sampleField(setup.grid, setup.initial);
      expect(relativeDrift(mass(setup.grid, u), gaussianMass(a))).toBeLessThan(1e-12);
      expect(relativeDrift(schrodingerEnergy(setup.grid, u, setup.equation), gaussianEnergy(a))).toBeLessThan(1e-12);
      expect(relativeDrift(variance(setup.grid, u), gaussianVariance(a))).toBeLessThan(1e-12);
    }
    console.info(`A_M = ${A_MASS}, A_H = ${A_ENERGY}, H(1.6) = ${gaussianEnergy(1.6)}`);
    expect(relativeDrift(gaussianMass(A_MASS), MASS_Q)).toBeLessThan(1e-14);
    expect(Math.abs(gaussianEnergy(A_ENERGY))).toBeLessThan(1e-14);
    expect(A_MASS).toBeCloseTo(1.47336, 5);
    expect(A_ENERGY).toBeCloseTo(1.5098, 4);
  });

  it("[厳密解] 爆発解の t = 0 の質量はちょうど M[Q]、エネルギーは H = ∫y²Q²/4 > 0、V(0) = ∫y²Q²（格子上で 1e-12 以内）", () => {
    const setup = setupFor({ mode: 1 });
    const u = sampleField(setup.grid, (x) => blowupSolution(x, 0));
    const h = schrodingerEnergy(setup.grid, u, setup.equation);
    console.info(`爆発解: M = ${mass(setup.grid, u)}, H = ${h} (理論 ${MOMENT_Q / 4}), V(0) = ${variance(setup.grid, u)}`);
    expect(relativeDrift(mass(setup.grid, u), MASS_Q)).toBeLessThan(1e-12);
    expect(relativeDrift(h, MOMENT_Q / 4)).toBeLessThan(1e-12);
    expect(relativeDrift(variance(setup.grid, u), MOMENT_Q)).toBeLessThan(1e-12);
  });

  it("[厳密解] 爆発解（T = 1）との相対 L² 誤差: Δt = 1e-4 で t = 0.5 は 1e-6 未満、t = 0.75 は 6e-5 未満。ページの設定（Δt = 2e-5）では t = 0.9 まで 1e-3 未満", () => {
    const [e05, e075] = exactErrors({ dt: 1e-4 }, [0.5, 0.75]);
    console.info(`Δt = 1e-4: t = 0.5 で ${e05!.toExponential(3)}, t = 0.75 で ${e075!.toExponential(3)}`);
    expect(e05).toBeLessThan(1e-6);
    expect(e075).toBeLessThan(6e-5);
    const r = trace(setupFor({ mode: 1 }), 500);
    const setup = r.setup;
    expect(r.stopped).toBe(false);
    expect(Math.abs(r.t - 0.9)).toBeLessThan(1e-9);
    // 0.9 での誤差（ページの設定）
    const [e09] = exactErrors({}, [0.9]);
    console.info(`Δt = 2e-5: t = 0.9 で ${e09!.toExponential(3)}, max|u| = ${r.peakFinal.toFixed(4)} (理論 ${(groundState(0) / Math.sqrt(0.1)).toFixed(4)})`);
    expect(e09).toBeLessThan(1e-3);
    expect(Math.abs(r.peakFinal - groundState(0) / Math.sqrt(0.1))).toBeLessThan(1e-2);
    expect(setup.tEnd).toBe(0.9);
  });

  it("[収束] 爆発解との誤差は Δt を半分にすると 1/4 になり（t = 0.5・0.75 で比 4 ± 0.4）、格子点を倍にしても変わらない（相対 1e-3 以内）", () => {
    const a = exactErrors({ dt: 1e-4 }, [0.5, 0.75]);
    const b = exactErrors({ dt: 5e-5 }, [0.5, 0.75]);
    const c = exactErrors({ dt: 5e-5, n: 4096 }, [0.5, 0.75]);
    const ratios = a.map((v, i) => v / b[i]!);
    console.info(`誤差 Δt=1e-4: ${a.map((v) => v.toExponential(3))}, Δt=5e-5: ${b.map((v) => v.toExponential(3))}, 比 ${ratios.map((v) => v.toFixed(4))}, N=4096: ${c.map((v) => v.toExponential(3))}`);
    for (const r of ratios) expect(Math.abs(r - 4)).toBeLessThan(0.4);
    for (let i = 0; i < b.length; i++) expect(relativeDrift(c[i]!, b[i]!)).toBeLessThan(1e-3);
  });
});

describe("ガウス型 A = 1.6（H < 0）の集中", () => {
  const page = trace(setupFor({ mode: 0, a: 1.6 }));

  it("[保存量] 打ち切るまで質量の相対的なずれ 1e-11 未満。virial 恒等式とのずれ |V − (V(0) + 4Ht²)| / V(0) は max|u| < 4 の間 1e-6 未満、打ち切るまで 5e-6 未満", () => {
    console.info(
      `A = 1.6: 打ち切り t = ${page.t.toFixed(5)}, 質量のずれ ${page.massDrift.toExponential(2)}, virial のずれ ${page.virialBefore4.toExponential(2)}（max|u| < 4）/ ${page.virialAll.toExponential(2)}（全体）, エネルギーの相対的なずれ ${page.energyBefore4.toExponential(2)}（max|u| < 4）/ ${page.energyAll.toExponential(2)}（全体）`,
    );
    expect(page.stopped).toBe(true);
    expect(page.massDrift).toBeLessThan(1e-11);
    expect(page.virialBefore4).toBeLessThan(1e-6);
    expect(page.virialAll).toBeLessThan(5e-6);
  });

  it("[保存量] エネルギー H の相対的なずれは max|u| < 4 の間 1e-3 未満（集中して |u_x| が大きくなると時間刻みの誤差で増え、打ち切りまでで 0.1 未満）", () => {
    expect(page.energyBefore4).toBeLessThan(1e-3);
    expect(page.energyAll).toBeLessThan(0.1);
  });

  it("[収束] max|u| が 4・6 を初めて超える時刻が (N, Δt) = (2048, 2e-5) と (4096, 1e-5) で 1e-4 以内（6 は 0.2825 ± 0.0005）。virial の放物線が 0 になる時刻 √(V(0)/4|H|) ≈ 0.489 より前", () => {
    const fine = trace(setupFor({ mode: 0, a: 1.6 }, { n: 4096, dt: 1e-5 }), 1000);
    const tStar = Math.sqrt(gaussianVariance(1.6) / (-4 * gaussianEnergy(1.6)));
    const c = [4, 6].map((l) => [page.crossing(l), fine.crossing(l)] as const);
    console.info(`max|u| が 4・6 を超える時刻: ${c.map(([p, f]) => `${p.toFixed(6)} / ${f.toFixed(6)}`).join(", ")}; t* = ${tStar.toFixed(4)}; 打ち切り ${page.t.toFixed(5)} / ${fine.t.toFixed(5)}`);
    for (const [p, f] of c) expect(Math.abs(p - f)).toBeLessThan(1e-4);
    expect(Math.abs(c[1]![0] - 0.2825)).toBeLessThan(5e-4);
    expect(fine.stopped).toBe(true);
    expect(Math.abs(page.t - fine.t)).toBeLessThan(1e-4);
    expect(tStar).toBeCloseTo(0.489, 3);
    expect(page.t).toBeLessThan(tStar);
    // 打ち切りまでのエネルギーのずれは時間刻みの誤差: Δt を半分にすると 1/3 未満になる
    console.info(`エネルギーの相対的なずれ（打ち切りまで）: ${page.energyAll.toExponential(2)} / ${fine.energyAll.toExponential(2)}`);
    expect(fine.energyAll).toBeLessThan(page.energyAll / 3);
  });
});

describe("振幅の範囲の端と、質量が M[Q] より小さい場合", () => {
  it("[収束] A = 1.0・1.2・1.4（M < M[Q]）は t = 0.4 まで打ち切らず、max|u| が初めの値の 1.1 倍未満で、t = 0.4 には初めの値より低い。格子点と時間刻みを半分にしても同じ（max|u| の差 1e-3 未満）", () => {
    for (const a of [1.0, 1.2, 1.4]) {
      const r = trace(setupFor({ mode: 0, a }), 1000);
      const h = trace(setupFor({ mode: 0, a }, { n: 1024, dt: 1e-5 }), 1000);
      console.info(`A = ${a}: M/M[Q] = ${(gaussianMass(a) / MASS_Q).toFixed(3)}, max|u| の最大 ${r.peakMax.toFixed(4)} / ${h.peakMax.toFixed(4)}, t = 0.4 で ${r.peakFinal.toFixed(4)} / ${h.peakFinal.toFixed(4)}`);
      expect(gaussianMass(a)).toBeLessThan(MASS_Q);
      for (const x of [r, h]) {
        expect(x.stopped).toBe(false);
        expect(Math.abs(x.t - T_GAUSS)).toBeLessThan(1e-9);
        expect(x.peakMax).toBeLessThan(1.1 * a);
        expect(x.peakFinal).toBeLessThan(a);
      }
      expect(Math.abs(r.peakFinal - h.peakFinal)).toBeLessThan(1e-3);
      expect(Math.abs(r.peakMax - h.peakMax)).toBeLessThan(1e-3);
    }
  });

  it("[収束] 範囲の上端 A = 2.2 も、max|u| が 6 を超える時刻が (2048, 2e-5) と (4096, 1e-5) で 1e-4 以内", () => {
    const r = trace(setupFor({ mode: 0, a: 2.2 }));
    const f = trace(setupFor({ mode: 0, a: 2.2 }, { n: 4096, dt: 1e-5 }), 1000);
    console.info(`A = 2.2: ${r.crossing(STOP_AT).toFixed(6)} / ${f.crossing(STOP_AT).toFixed(6)}, 質量のずれ ${r.massDrift.toExponential(2)}, virial ${r.virialAll.toExponential(2)}`);
    expect(r.stopped && f.stopped).toBe(true);
    expect(Math.abs(r.crossing(STOP_AT) - f.crossing(STOP_AT))).toBeLessThan(1e-4);
    expect(r.massDrift).toBeLessThan(1e-11);
    expect(r.virialAll).toBeLessThan(5e-6);
  });

  it("[保存量] virial の放物線の係数: 厳密な爆発解では V(t) = (1 − t)²∫y²Q² そのもの、ガウス型では V'(0) = 0", () => {
    const p = virialParabola(1, 0);
    for (const t of [0, 0.3, 0.9]) expect(Math.abs(p.v0 + p.v1 * t + 4 * p.h * t * t - (1 - t) ** 2 * MOMENT_Q)).toBeLessThan(1e-14);
    expect(virialParabola(0, 1.6).v1).toBe(0);
  });
});

describe("やってみる", () => {
  it("[やってみる] 質量が M[Q] より小さい: A = 1.2 で M/M[Q] = 0.66、max|u| は 1.25 未満にとどまり、t = 0.4 で 1 未満", () => {
    const params = preset("質量が M[Q] より小さい");
    const r = trace(setupFor(params), 1000);
    console.info(`M/M[Q] = ${(gaussianMass(params.a!) / MASS_Q).toFixed(4)}, max ${r.peakMax.toFixed(4)}, t = 0.4 で ${r.peakFinal.toFixed(4)}`);
    expect((gaussianMass(params.a!) / MASS_Q).toFixed(2)).toBe("0.66");
    expect(r.stopped).toBe(false);
    expect(r.peakMax).toBeGreaterThan(params.a!);
    expect(r.peakMax).toBeLessThan(1.25);
    expect(r.peakFinal).toBeLessThan(1);
  });

  it("[やってみる] エネルギーが負: A = 1.6 で H ≈ −0.84、t* ≈ 0.489 より前の t ≈ 0.2825 で max|u| が 6 に達して打ち切る", () => {
    const params = preset("エネルギーが負");
    const r = trace(setupFor(params), 1000);
    const h = gaussianEnergy(params.a!);
    const tStar = Math.sqrt(gaussianVariance(params.a!) / (-4 * h));
    expect(h).toBeCloseTo(-0.84, 2);
    expect(tStar).toBeCloseTo(0.489, 3);
    expect(r.stopped).toBe(true);
    expect(r.peakFinal).toBeGreaterThanOrEqual(STOP_AT);
    expect(Math.abs(r.t - 0.2825)).toBeLessThan(5e-4);
  });

  it("[やってみる] 厳密な爆発解: 質量 M[Q]・H > 0 の解が t = 0.9 まで厳密解と相対 L² 誤差 1e-3 未満で重なる", () => {
    const params = preset("厳密な爆発解");
    const setup = setupFor(params);
    const solver = createSolver(setup);
    const u0 = solver.snapshot();
    expect(relativeDrift(mass(setup.grid, u0), MASS_Q)).toBeLessThan(1e-12);
    expect(schrodingerEnergy(setup.grid, u0, setup.equation)).toBeGreaterThan(0);
    let worst = 0;
    const total = totalSteps(setup);
    for (let done = 0; done < total; done += 4500) {
      solver.step(Math.min(4500, total - done));
      worst = Math.max(worst, relativeL2Error(setup.grid, solver.snapshot(), sampleExact(setup, solver.t)!));
    }
    console.info(`厳密な爆発解: t = ${solver.t.toFixed(3)} までの相対 L² 誤差の最大 ${worst.toExponential(3)}`);
    expect(Math.abs(solver.t - 0.9)).toBeLessThan(1e-9);
    expect(worst).toBeLessThan(1e-3);
  });
});
