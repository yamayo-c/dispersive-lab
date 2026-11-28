import { describe, expect, it } from "vitest";
import { gradientNormSquared, mass, relativeDrift } from "../../../lib/conserved";
import { relativeL2Error } from "../../../lib/norms";
import { createSolver, defaultParams, sampleExact, totalSteps, type LinearSetup } from "../../../lib/simulation";
import { presetValues } from "../../../site/presets";
import { FFT, wavenumbers } from "../../../solvers/fft";
import { gridPoints, gridSpacing, type ComplexField, type Grid1D } from "../../../solvers/grid";
import presets from "./presets";
import sim, { CENTER, groupVelocity, LENGTH, phaseVelocity, wrap } from "./sim";

function setupOf(params: Record<string, number>): LinearSetup {
  const s = sim.setup({ ...defaultParams(sim), ...params });
  if (s.kind !== "linear") throw new Error("線形の設定のはず");
  return s;
}

const CORNERS = [
  { k0: 0.5, s: 4 },
  { k0: 0.5, s: 8 },
  { k0: 3, s: 4 },
  { k0: 3, s: 8 },
];

/** ページと同じ設定で、コマごとに f(t, u) を呼びながら tEnd まで計算する */
function eachFrame(setup: LinearSetup, f: (t: number, u: ComplexField) => void) {
  const solver = createSolver(setup);
  const frames = totalSteps(setup) / setup.stepsPerFrame;
  for (let i = 0; i <= frames; i++) {
    if (i > 0) solver.step(setup.stepsPerFrame);
    f(solver.t, solver.snapshot());
  }
  return solver;
}

/** 印 xm を原点にした周期的な座標で測った |u|² の重心のずれ（包絡線の頂点 = 重心。Gauss 型なので一致する） */
function centroidOffset(grid: Grid1D, u: ComplexField, xm: number): number {
  const x = gridPoints(grid);
  let m0 = 0;
  let m1 = 0;
  for (let j = 0; j < grid.n; j++) {
    const w = u.re[j]! ** 2 + u.im[j]! ** 2;
    m0 += w;
    m1 += w * wrap(x[j]! - xm);
  }
  return m1 / m0;
}

/** 最寄りの格子点の番号 */
function nearest(grid: Grid1D, xv: number): number {
  const dx = gridSpacing(grid);
  return ((Math.round((wrap(xv) - grid.xMin) / dx) % grid.n) + grid.n) % grid.n;
}

/**
 * 格子の上の解を Fourier 級数で補間し、格子点でない点 x での値 u(x) と微分 u_x(x) を返す
 * （周期的で帯域制限された関数なので、補間はスペクトル精度）。
 */
function evalAt(grid: Grid1D, u: ComplexField, xv: number): { u: [number, number]; ux: [number, number] } {
  const re = u.re.slice();
  const im = u.im.slice();
  new FFT(grid.n).forward(re, im);
  const k = wavenumbers(grid.n, grid.length);
  const y = xv - grid.xMin;
  const v: [number, number] = [0, 0];
  const d: [number, number] = [0, 0];
  for (let j = 0; j < grid.n; j++) {
    const c = Math.cos(k[j]! * y);
    const s = Math.sin(k[j]! * y);
    const a = re[j]! * c - im[j]! * s;
    const b = re[j]! * s + im[j]! * c;
    v[0] += a;
    v[1] += b;
    // ik を掛ける
    d[0] -= k[j]! * b;
    d[1] += k[j]! * a;
  }
  return { u: [v[0] / grid.n, v[1] / grid.n], ux: [d[0] / grid.n, d[1] / grid.n] };
}

/**
 * 包絡線の頂点（x₀ + 2k₀t）での山の速さ −φ_t/φ_x（φ = arg u）を数値解から測る。
 * φ_x = Im(ū u_x)/|u|²（u_x はスペクトル微分）、φ_t = Im(ū u_t)/|u|²（u_t は時刻 t ± h の解の中心差分）。
 */
function crestSpeedAtPeak(setup: LinearSetup, t: number): number {
  const g = setup.grid;
  const h = 1e-3;
  const at = (tt: number) => {
    const s = createSolver({ ...setup, dt: tt });
    s.step(1);
    return s.snapshot();
  };
  const xc = setup.markers!(t)[0]!.x;
  const { u, ux } = evalAt(g, at(t), xc);
  const up = evalAt(g, at(t + h), xc).u;
  const um = evalAt(g, at(t - h), xc).u;
  const [a, b] = u;
  const r2 = a * a + b * b;
  const phx = (a * ux[1] - b * ux[0]) / r2;
  const utRe = (up[0] - um[0]) / (2 * h);
  const utIm = (up[1] - um[1]) / (2 * h);
  const pht = (a * utIm - b * utRe) / r2;
  return -pht / phx;
}

/** 厳密解から出した、包絡線の頂点の山の速さ k₀ + 1/(k₀ s² (1 + (2t/s²)²)) */
function crestSpeedTheory(k0: number, s: number, t: number): number {
  const r = (2 * t) / (s * s);
  return k0 + 1 / (k0 * s * s * (1 + r * r));
}

describe("位相速度と群速度", () => {
  it("[厳密解] 既定のパラメータと範囲の四隅で、t = tEnd の解が Gauss 波束の厳密解と一致する", () => {
    let worst = 0;
    for (const p of [defaultParams(sim), ...CORNERS]) {
      const setup = setupOf(p);
      const solver = createSolver(setup);
      solver.step(totalSteps(setup));
      worst = Math.max(worst, relativeL2Error(setup.grid, solver.snapshot(), sampleExact(setup, solver.t)!));
    }
    console.info(`phase-group-velocity: 厳密解との相対 L² 誤差の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-10);
  });

  it("[厳密解] 包絡線の印 x₀ + 2k₀t が、どのコマでも数値解の |u|² の重心（包絡線の頂点）に重なる", () => {
    let worst = 0;
    for (const p of [defaultParams(sim), ...CORNERS]) {
      const setup = setupOf(p);
      eachFrame(setup, (t, u) => {
        worst = Math.max(worst, Math.abs(centroidOffset(setup.grid, u, setup.markers!(t)[0]!.x)));
      });
    }
    console.info(`phase-group-velocity: 包絡線の印と |u|² の重心のずれの最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-6);
  });

  it("[厳密解] 包絡線の頂点にある山の速さ（数値解から測った −φ_t/φ_x）が k₀ + 1/(k₀s²(1 + (2t/s²)²)) と一致し、既定の設定では ω/k = k₀ と 1% 以内", () => {
    let worstTheory = 0;
    for (const p of [defaultParams(sim), ...CORNERS]) {
      const setup = setupOf(p);
      for (const t of [0.5, 3, 5.5]) {
        const v = crestSpeedAtPeak(setup, t);
        worstTheory = Math.max(worstTheory, Math.abs(v - crestSpeedTheory(p.k0!, p.s!, t)));
      }
    }
    const d = defaultParams(sim);
    const rows = [0.5, 3, 5.5].map((t) => crestSpeedAtPeak(setupOf(d), t));
    console.info(
      `phase-group-velocity: 頂点の山の速さ（既定 k₀ = 2, s = 6）t = 0.5, 3, 5.5 で ${rows.map((v) => v.toFixed(5)).join(", ")}。理論式との差の最大 ${worstTheory.toExponential(2)}`,
    );
    expect(worstTheory).toBeLessThan(1e-4);
    for (const v of rows) expect(Math.abs(v - phaseVelocity(d.k0!)) / phaseVelocity(d.k0!)).toBeLessThan(0.01);
  });

  it("[厳密解] 既定の設定では、山の印の位置の位相 arg u のずれが t = 6 までずっと 1/8 周期（π/4）未満で、印は山にとどまる", () => {
    const setup = setupOf(defaultParams(sim));
    let worst = 0;
    eachFrame(setup, (t, u) => {
      const j = nearest(setup.grid, setup.markers!(t)[1]!.x);
      worst = Math.max(worst, Math.abs(Math.atan2(u.im[j]!, u.re[j]!)));
    });
    console.info(`phase-group-velocity: 既定の設定で山の印の位置の |arg u| の最大 = ${worst.toFixed(4)}（π/4 = ${(Math.PI / 4).toFixed(4)}）`);
    expect(worst).toBeLessThan(Math.PI / 4);
  });

  it("[厳密解] 既定の設定の t = 6 では、包絡線の印は山の印より 12 前にあり、山の印の位置の |u| は頂点の 1/4 未満（山は包絡線の後ろの裾に取り残される）", () => {
    const setup = setupOf(defaultParams(sim));
    const solver = eachFrame(setup, () => {});
    const u = solver.snapshot();
    const [env, crest] = setup.markers!(solver.t);
    const abs = (j: number) => Math.hypot(u.re[j]!, u.im[j]!);
    let peak = 0;
    for (let j = 0; j < setup.grid.n; j++) peak = Math.max(peak, abs(j));
    const ratio = abs(nearest(setup.grid, crest!.x)) / peak;
    console.info(`phase-group-velocity: t = 6 で印の間隔 ${(env!.x - crest!.x).toFixed(6)}、山の印の |u| / 頂点の |u| = ${ratio.toFixed(4)}`);
    expect(Math.abs(env!.x - crest!.x - 12)).toBeLessThan(1e-9);
    expect(ratio).toBeLessThan(0.25);
  });

  it("[保存量] 質量 ∫|u|² とエネルギー ∫|u_x|² の相対変化が 1e-12 未満", () => {
    let worst = 0;
    for (const p of [defaultParams(sim), ...CORNERS]) {
      const setup = setupOf(p);
      const solver = createSolver(setup);
      const u0 = solver.snapshot();
      solver.step(totalSteps(setup));
      const u = solver.snapshot();
      worst = Math.max(
        worst,
        relativeDrift(mass(setup.grid, u), mass(setup.grid, u0)),
        relativeDrift(gradientNormSquared(setup.grid, u), gradientNormSquared(setup.grid, u0)),
      );
    }
    console.info(`phase-group-velocity: 質量・エネルギーの相対変化の最大 = ${worst.toExponential(3)}`);
    expect(worst).toBeLessThan(1e-12);
  });

  it("[収束] 最も高い波数を含む設定（k₀ = 3, s = 4）で格子点を半分（N = 512）にしても、厳密解との誤差が 1e-10 未満のまま", () => {
    const base = setupOf({ k0: 3, s: 4 });
    const coarse = { ...base, grid: { ...base.grid, n: base.grid.n / 2 } };
    const solver = createSolver(coarse);
    solver.step(totalSteps(coarse));
    const err = relativeL2Error(coarse.grid, solver.snapshot(), sampleExact(coarse, solver.t)!);
    console.info(`phase-group-velocity N = 512: 相対 L² 誤差 = ${err.toExponential(3)}`);
    expect(err).toBeLessThan(1e-10);
  });

  it("印の速さの比 (dω/dk)/(ω/k) はどの k₀ でも 2", () => {
    for (let k0 = 0.5; k0 <= 3; k0 += 0.5) expect(groupVelocity(k0) / phaseVelocity(k0)).toBe(2);
    expect(CENTER).toBeLessThan(0);
    expect(LENGTH).toBe(80);
  });
});

const preset = (label: string) => presets.find((p) => p.label === label)!;

describe("やってみる", () => {
  it("[やってみる] ゆっくり: k₀ = 1 では印の速さが 1 と 2 で、t = 6 で包絡線の頂点（|u|² の重心）は山の印より 6 前にある", () => {
    const setup = setupOf(presetValues(preset("ゆっくり"), defaultParams(sim)));
    const solver = eachFrame(setup, () => {});
    const [env, crest] = setup.markers!(solver.t);
    const peak = env!.x + centroidOffset(setup.grid, solver.snapshot(), env!.x);
    console.info(`phase-group-velocity k₀ = 1: t = 6 で頂点 ${peak.toFixed(6)}、山の印 ${crest!.x.toFixed(6)}`);
    expect(Math.abs(peak - crest!.x - 6)).toBeLessThan(1e-6);
    expect(env!.label).toContain("= 2");
    expect(crest!.label).toContain("= 1");
  });

  it("[やってみる] 細い包絡線: s = 4 では包絡線が速く広がり、山の印の位置の位相が t = 6 までに 1/8 周期（π/4）以上ずれる", () => {
    const setup = setupOf(presetValues(preset("細い包絡線"), defaultParams(sim)));
    let worst = 0;
    eachFrame(setup, (t, u) => {
      const j = nearest(setup.grid, setup.markers!(t)[1]!.x);
      worst = Math.max(worst, Math.abs(Math.atan2(u.im[j]!, u.re[j]!)));
    });
    console.info(`phase-group-velocity s = 4: 山の印の位置の |arg u| の最大 ${worst.toFixed(4)}`);
    expect(worst).toBeGreaterThan(Math.PI / 4);
  });
});
