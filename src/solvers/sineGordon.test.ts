import { describe, expect, it } from "vitest";
import { relativeDrift, sineGordonEnergy } from "../lib/conserved";
import { sgBreather, sgKink, sgKinkAntikink, sgKinkKink } from "../lib/exact";
import { gridPoints, makeGrid, type Grid1D } from "./grid";
import { SineGordonSolver } from "./sineGordon";

type Exact = (x: number, t: number) => readonly [number, number];

/** f(·, t0) から tEnd まで dt で計算し、f(·, tEnd) との最大誤差を返す */
function solveAndCompare(grid: Grid1D, f: Exact, winding: number, t0: number, tEnd: number, dt: number) {
  const x = gridPoints(grid);
  const solver = new SineGordonSolver(grid, dt, winding);
  solver.setState(
    x.map((xi) => f(xi, t0)[0]),
    x.map((xi) => f(xi, t0)[1]),
    t0,
  );
  const steps = Math.round((tEnd - t0) / dt);
  expect(Math.abs(steps * dt - (tEnd - t0))).toBeLessThan(1e-9);
  const e0 = sineGordonEnergy(grid, solver.values(), solver.velocity(), winding);
  solver.step(steps);
  const u = solver.values();
  let err = 0;
  for (let j = 0; j < grid.n; j++) err = Math.max(err, Math.abs(u[j]! - f(x[j]!, solver.t)[0]));
  const e1 = sineGordonEnergy(grid, u, solver.velocity(), winding);
  return { err, e0, drift: relativeDrift(e1, e0), t: solver.t };
}

describe("sine-Gordon の Fourier スペクトル法 + 4 次 Yoshida 分割", () => {
  const grid = makeGrid(1024, 80);

  it("[厳密解] 動くキンク 1 個（巻き数 1）が 4 arctan e^{γ(x − vt)} どおりに進み、エネルギーは 8γ", () => {
    for (const v of [0, 0.5]) {
      const f: Exact = (x, t) => sgKink(v, -5, x, t);
      const { err, e0, drift } = solveAndCompare(grid, f, 1, 0, 20, 0.02);
      const g = 1 / Math.sqrt(1 - v * v);
      console.info(`キンク v = ${v}: 最大誤差 ${err.toExponential(2)}, E = ${e0.toFixed(10)}（8γ = ${(8 * g).toFixed(10)}）, ずれ ${drift.toExponential(2)}`);
      expect(err).toBeLessThan(1e-5);
      expect(relativeDrift(e0, 8 * g)).toBeLessThan(1e-10);
      expect(drift).toBeLessThan(1e-10);
    }
  });

  it("[厳密解] キンク–反キンク・キンク–キンク・ブリーザーと一致し、エネルギーが 16γ・16√(1 − ω²)", () => {
    const v = 0.5;
    const g = 1 / Math.sqrt(1 - v * v);
    const cases: { name: string; f: Exact; winding: number; t0: number; t1: number; energy: number }[] = [
      { name: "キンク–反キンク", f: (x, t) => sgKinkAntikink(v, x, t), winding: 0, t0: -20, t1: 20, energy: 16 * g },
      { name: "キンク–キンク", f: (x, t) => sgKinkKink(v, x, t), winding: 2, t0: -20, t1: 20, energy: 16 * g },
      {
        name: "ブリーザー ω = 0.6",
        f: (x, t) => sgBreather(0.6, x, t),
        winding: 0,
        t0: 0,
        // 4 周期 = 8π/0.6。刻みは 0.02 に近い値で、ちょうど割り切れるものにする
        t1: (8 * Math.PI) / 0.6,
        energy: 16 * Math.sqrt(1 - 0.36),
      },
    ];
    for (const c of cases) {
      const steps = Math.round((c.t1 - c.t0) / 0.02);
      const { err, e0, drift } = solveAndCompare(grid, c.f, c.winding, c.t0, c.t1, (c.t1 - c.t0) / steps);
      console.info(`${c.name}: 最大誤差 ${err.toExponential(2)}, E = ${e0.toFixed(10)}（理論 ${c.energy.toFixed(10)}）, ずれ ${drift.toExponential(2)}`);
      expect(err).toBeLessThan(1e-4);
      expect(relativeDrift(e0, c.energy)).toBeLessThan(1e-8);
      expect(drift).toBeLessThan(1e-10);
    }
  });

  it("[収束] 時間刻みを半分にすると誤差がおよそ 1/16 になる（4 次精度）", () => {
    const f: Exact = (x, t) => sgKinkAntikink(0.5, x, t);
    const errors = [0.04, 0.02, 0.01].map((dt) => solveAndCompare(grid, f, 0, -20, 20, dt).err);
    const ratios = errors.slice(1).map((e, i) => errors[i]! / e);
    console.info(`キンク–反キンク: 最大誤差 ${errors.map((e) => e.toExponential(3)).join(" → ")}, 比 ${ratios.map((r) => r.toFixed(2)).join(", ")}`);
    for (const r of ratios) {
      expect(r).toBeGreaterThan(12);
      expect(r).toBeLessThan(20);
    }
  });

  it("step(n) を 1 回呼ぶのと step(1) を n 回呼ぶのは同じ結果になる", () => {
    const g = makeGrid(256, 40);
    const x = gridPoints(g);
    const a = new SineGordonSolver(g, 0.02, 1);
    const b = new SineGordonSolver(g, 0.02, 1);
    const u0 = x.map((xi) => sgKink(0.3, 0, xi, 0)[0]);
    const v0 = x.map((xi) => sgKink(0.3, 0, xi, 0)[1]);
    a.setState(u0, v0);
    b.setState(u0, v0);
    a.step(50);
    for (let i = 0; i < 50; i++) b.step(1);
    expect(a.t).toBeCloseTo(1, 12);
    expect(Array.from(a.values())).toEqual(Array.from(b.values()));
  });
});
