/**
 * トップのヒーロー「広がる／まとまる」（案）の検証。画面の文の主張（src/hero/sim.ts の SPREAD_MAX・KEEP_MIN）を、
 * ブラウザと同じ計算（src/hero/run.ts の runHero）で確かめる。
 */
import { describe, expect, it } from "vitest";
import { mass, relativeDrift, schrodingerEnergy } from "../lib/conserved";
import { createSolver, totalSteps, type SchrodingerSetup } from "../lib/simulation";
import { FFT } from "../solvers/fft";
import { gridPoints, gridSpacing } from "../solvers/grid";
import { heroSetup, logLogSlope, runHero } from "./run";
import { A_MAX, A_MIN, CORE, KEEP_MIN, SLOPE_WINDOW, SPREAD_MAX } from "./sim";

const ROWS = 321; // t = 0, 0.05, …, 16（SLOPE_WINDOW の両端が行に乗る）
const SMALL = [A_MIN, 0.3, SPREAD_MAX];
const LARGE = [KEEP_MIN, 1.4, 1.6, 1.8, A_MAX];
const [T0, T1] = SLOPE_WINDOW;

/** tEnd での、|x| < CORE にある質量の割合 */
function coreFraction(setup: SchrodingerSetup): number {
  const solver = createSolver(setup);
  solver.step(totalSteps(setup));
  const u = solver.snapshot();
  const x = gridPoints(setup.grid);
  const dx = gridSpacing(setup.grid);
  let inner = 0;
  for (let j = 0; j < x.length; j++) if (Math.abs(x[j]!) < CORE) inner += (u.re[j]! ** 2 + u.im[j]! ** 2) * dx;
  return inner / mass(setup.grid, u);
}

/** t ∈ [T0, T1] での max|u| の最小 */
function minSupInWindow(setup: SchrodingerSetup): number {
  const run = runHero(setup, ROWS);
  let m = Infinity;
  for (let i = 0; i < ROWS; i++) if (run.t[i]! >= T0 - 1e-9 && run.t[i]! <= T1 + 1e-9) m = Math.min(m, run.supNorm[i]!);
  return m;
}

describe("ヒーロー: 広がる／まとまる", () => {
  it(`振幅 ${SPREAD_MAX} 以下では、t = ${T0}〜${T1} の max|u| の log-log の傾きが −1/2 に近い（広がる）`, () => {
    for (const A of SMALL) {
      const slope = logLogSlope(runHero(heroSetup(A), ROWS), T0, T1);
      console.info(`hero A = ${A}: 傾き = ${slope.toFixed(4)}`);
      expect(slope, `A = ${A}`).toBeGreaterThan(-0.52);
      expect(slope, `A = ${A}`).toBeLessThan(-0.46);
    }
  });

  it(`振幅 ${KEEP_MIN} 以上では、max|u| が下がらず（t = ${T0}〜${T1} で A/2 以上、傾きの絶対値 0.1 未満）、質量の 85% 以上が |x| < ${CORE} に残る（まとまる）`, () => {
    for (const A of LARGE) {
      const setup = heroSetup(A);
      const slope = logLogSlope(runHero(setup, ROWS), T0, T1);
      const minSup = minSupInWindow(setup);
      const core = coreFraction(setup);
      console.info(`hero A = ${A}: 傾き = ${slope.toFixed(4)}, 窓の中の max|u| の最小 = ${minSup.toFixed(3)}, 中心の質量の割合 = ${core.toFixed(3)}`);
      expect(Math.abs(slope), `A = ${A}`).toBeLessThan(0.1);
      expect(minSup, `A = ${A}`).toBeGreaterThan(A / 2);
      expect(core, `A = ${A}`).toBeGreaterThan(0.85);
    }
  });

  it(`小さい振幅では、中心に残る質量は 30% 未満（広がる側と、まとまる側を取り違えていない）`, () => {
    for (const A of SMALL) {
      const core = coreFraction(heroSetup(A));
      expect(core, `A = ${A}`).toBeLessThan(0.3);
    }
  });

  it("[保存量] 振幅の範囲の両端と中ほどで、質量とエネルギーが保存される", () => {
    for (const A of [A_MIN, 1, A_MAX]) {
      const setup = heroSetup(A);
      const fft = new FFT(setup.grid.n);
      const solver = createSolver(setup);
      const u0 = solver.snapshot();
      solver.step(totalSteps(setup));
      const u = solver.snapshot();
      const dm = relativeDrift(mass(setup.grid, u), mass(setup.grid, u0));
      const de = relativeDrift(schrodingerEnergy(setup.grid, u, setup.equation, fft), schrodingerEnergy(setup.grid, u0, setup.equation, fft));
      console.info(`hero A = ${A}: 質量の相対変化 = ${dm.toExponential(2)}, エネルギーの相対変化 = ${de.toExponential(2)}`);
      expect(dm, `A = ${A}`).toBeLessThan(1e-12);
      expect(de, `A = ${A}`).toBeLessThan(2e-3);
    }
  });

  it("[収束] 時間刻みを半分、格子点を倍、区間を倍にしても結論（max|u| の傾き）が変わらない", () => {
    const variants = [{ dt: heroSetup(1).dt / 2 }, { n: heroSetup(1).grid.n * 2 }, { length: heroSetup(1).grid.length * 2, n: heroSetup(1).grid.n * 2 }];
    for (const A of [SPREAD_MAX, KEEP_MIN, A_MAX]) {
      const base = logLogSlope(runHero(heroSetup(A), ROWS), T0, T1);
      for (const v of variants) {
        const slope = logLogSlope(runHero(heroSetup(A, v), ROWS), T0, T1);
        console.info(`hero A = ${A} ${JSON.stringify(v)}: 傾き = ${slope.toFixed(4)}（基準 ${base.toFixed(4)}）`);
        expect(Math.abs(slope - base), `A = ${A} ${JSON.stringify(v)}`).toBeLessThan(0.02);
      }
    }
  });
});
