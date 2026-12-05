import { describe, expect, it } from "vitest";
import { kleinGordonEnergy, relativeDrift } from "../lib/conserved";
import { duffingParams, ellipticK, jacobiElliptic, nlkgDuffingWave } from "../lib/exact";
import { gridPoints, makeGrid, type Grid1D } from "./grid";
import { CubicKleinGordon, FreeKleinGordon } from "./kleinGordon";

/** 走る Duffing 波（nlkgDuffingWave）がちょうど periods 周期入る区間 */
function waveGrid(lambda: number, a: number, v: number, periods: number, n: number): Grid1D {
  const g = 1 / Math.sqrt(1 - v * v);
  return makeGrid(n, (periods * duffingParams(lambda, a).period) / (g * v));
}

/** 走る Duffing 波を t = 0 から tEnd まで dt で計算し、厳密解との最大誤差とエネルギーのずれを返す */
function solveWave(lambda: number, a: number, v: number, grid: Grid1D, tEnd: number, dt: number) {
  const x = gridPoints(grid);
  const solver = new CubicKleinGordon(grid, dt, lambda);
  solver.setState(
    x.map((xi) => nlkgDuffingWave(lambda, a, v, xi, 0)[0]),
    x.map((xi) => nlkgDuffingWave(lambda, a, v, xi, 0)[1]),
  );
  const e0 = kleinGordonEnergy(grid, solver.values(), solver.velocity(), lambda);
  const steps = Math.round(tEnd / dt);
  expect(Math.abs(steps * dt - tEnd)).toBeLessThan(1e-9);
  solver.step(steps);
  const u = solver.values();
  let err = 0;
  for (let j = 0; j < grid.n; j++) err = Math.max(err, Math.abs(u[j]! - nlkgDuffingWave(lambda, a, v, x[j]!, solver.t)[0]));
  const drift = relativeDrift(kleinGordonEnergy(grid, u, solver.velocity(), lambda), e0);
  return { err, drift };
}

describe("Jacobi の楕円関数と Duffing 振動子の厳密解", () => {
  it("[厳密解] sn(K) = 1・cn(K) = 0、sn² + cn² = 1、K(0) = π/2、K(1/2) = Γ(1/4)²/(4√π)", () => {
    for (const m of [0.1, 0.5, 0.9]) {
      const K = ellipticK(m);
      const [sn, cn, dn] = jacobiElliptic(K, m);
      expect(Math.abs(sn - 1)).toBeLessThan(1e-14);
      expect(Math.abs(cn)).toBeLessThan(1e-7);
      expect(Math.abs(dn - Math.sqrt(1 - m))).toBeLessThan(1e-14);
      for (const u of [0.3, 1.7, -2.4, 10]) {
        const [s, c] = jacobiElliptic(u, m);
        expect(Math.abs(s * s + c * c - 1)).toBeLessThan(1e-14);
      }
    }
    expect(Math.abs(ellipticK(0) - Math.PI / 2)).toBeLessThan(1e-15);
    // Γ(1/4) = 3.6256099082219083119…
    const gamma14 = 3.6256099082219083;
    expect(Math.abs(ellipticK(0.5) - (gamma14 * gamma14) / (4 * Math.sqrt(Math.PI)))).toBeLessThan(1e-14);
  });

  it("[厳密解] 走る Duffing 波が u_tt − u_xx + u = λu³ を満たす（差分で確かめる）", () => {
    const h = 1e-3;
    for (const lambda of [-1, 1, -0.5]) {
      for (const v of [0, 0.6]) {
        let worst = 0;
        for (const [x, t] of [[0.3, 0.2], [-1.1, 2.5], [4, 7.3]] as const) {
          const u = (xx: number, tt: number) => nlkgDuffingWave(lambda, 0.6, v, xx, tt)[0];
          const c = u(x, t);
          const utt = (u(x, t + h) - 2 * c + u(x, t - h)) / (h * h);
          const uxx = (u(x + h, t) - 2 * c + u(x - h, t)) / (h * h);
          worst = Math.max(worst, Math.abs(utt - uxx + c - lambda * c ** 3));
          // u_t も差分と一致する
          const ut = (u(x, t + h) - u(x, t - h)) / (2 * h);
          worst = Math.max(worst, Math.abs(ut - nlkgDuffingWave(lambda, 0.6, v, x, t)[1]));
        }
        expect(worst).toBeLessThan(1e-5);
      }
    }
  });
});

describe("立方 NLKG の Fourier スペクトル法 + 4 次 Yoshida 分割", () => {
  it("[厳密解] 走る Duffing 波（λ = ±1、振幅 0.5、速さ 0.5）が t = 20 まで厳密解どおりに進み、エネルギーが保たれる", () => {
    for (const lambda of [-1, 1]) {
      const grid = waveGrid(lambda, 0.5, 0.5, 8, 256);
      const { err, drift } = solveWave(lambda, 0.5, 0.5, grid, 20, 0.02);
      console.info(`走る Duffing 波 λ = ${lambda}: L = ${grid.length.toFixed(3)}, 最大誤差 ${err.toExponential(2)}, エネルギーのずれ ${drift.toExponential(2)}`);
      expect(err).toBeLessThan(1e-7);
      expect(drift).toBeLessThan(1e-10);
    }
  });

  it("[収束] 時間刻みを半分にすると誤差がおよそ 1/16 になる（4 次精度）", () => {
    for (const lambda of [-1, 1]) {
      const grid = waveGrid(lambda, 0.6, 0.5, 8, 256);
      const errors = [0.2, 0.1, 0.05].map((dt) => solveWave(lambda, 0.6, 0.5, grid, 20, dt).err);
      const ratios = errors.slice(1).map((e, i) => errors[i]! / e);
      console.info(`走る Duffing 波 λ = ${lambda}: 最大誤差 ${errors.map((e) => e.toExponential(3)).join(" → ")}, 比 ${ratios.map((r) => r.toFixed(2)).join(", ")}`);
      for (const r of ratios) {
        expect(r).toBeGreaterThan(12);
        expect(r).toBeLessThan(20);
      }
    }
  });

  it("[厳密解] λ = 0 では線形 Klein–Gordon の厳密な解（FreeKleinGordon）と丸め誤差の範囲で一致する", () => {
    const grid = makeGrid(1024, 200);
    const x = gridPoints(grid);
    const u0 = x.map((xi) => 0.7 * Math.exp(-xi * xi / 2));
    const u1 = x.map((xi) => 0.3 * xi * Math.exp(-xi * xi / 2));
    const solver = new CubicKleinGordon(grid, 0.1, 0);
    solver.setState(u0, u1);
    solver.step(500);
    const free = new FreeKleinGordon(grid, u0, u1);
    const ref = free.values(solver.t);
    const u = solver.values();
    let err = 0;
    for (let j = 0; j < grid.n; j++) err = Math.max(err, Math.abs(u[j]! - ref[j]!));
    console.info(`λ = 0、t = 50: FreeKleinGordon との最大の差 ${err.toExponential(2)}`);
    expect(err).toBeLessThan(1e-12);
    // 1 点の値（pointValue）は values と同じ
    for (const j of [0, 300, grid.n / 2]) {
      const [p, pt] = free.pointValue(j, solver.t);
      expect(Math.abs(p - ref[j]!)).toBeLessThan(1e-13);
      expect(Math.abs(pt - solver.pointValue(j)[1])).toBeLessThan(1e-12);
    }
  });

  it("step(n) を 1 回呼ぶのと step(1) を n 回呼ぶのは同じ結果になる", () => {
    const g = makeGrid(256, 40);
    const x = gridPoints(g);
    const a = new CubicKleinGordon(g, 0.05, 1);
    const b = new CubicKleinGordon(g, 0.05, 1);
    const u0 = x.map((xi) => 0.5 * Math.exp(-xi * xi));
    const v0 = new Float64Array(g.n);
    a.setState(u0, v0);
    b.setState(u0, v0);
    a.step(40);
    for (let i = 0; i < 40; i++) b.step(1);
    expect(a.t).toBeCloseTo(2, 12);
    expect(Array.from(a.values())).toEqual(Array.from(b.values()));
  });
});
