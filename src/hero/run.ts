import { createSolver, totalSteps, type SchrodingerSetup } from "../lib/simulation";
import { makeGrid } from "../solvers/grid";
import { spacetimeFor } from "../viz/runSpacetime";
import type { Spacetime } from "../viz/spacetime";
import sim from "./sim";

/**
 * ヒーローの計算: 振幅 A の設定で solver を T_END まで回し、時空図の行ごとに解を取り出す。
 * ブラウザ（hero.worker.ts）と検証テスト（verify.test.ts）が同じこの関数を呼ぶので、
 * 画面の図・曲線と、テストで確かめた数値は同じ計算から出る。
 */
export interface HeroRun {
  setup: SchrodingerSetup;
  /** 時空図（rows > 1 で xRange を渡したときだけ） */
  spacetime?: Spacetime;
  /** 行ごとの時刻 t と、区間全体での max|u| */
  t: Float64Array;
  supNorm: Float64Array;
}

/** 振幅 A の設定。検証テストは override で時間刻み・格子・区間を変えて結論が変わらないことを確かめる */
export function heroSetup(A: number, override: { dt?: number; n?: number; length?: number } = {}): SchrodingerSetup {
  const base = sim.setup({ A }) as SchrodingerSetup;
  return {
    ...base,
    dt: override.dt ?? base.dt,
    grid: makeGrid(override.n ?? base.grid.n, override.length ?? base.grid.length),
  };
}

/** setup の計算を rows 行（t = 0 から tEnd まで等間隔）に分けて回す。width を渡すと時空図も作る */
export function runHero(setup: SchrodingerSetup, rows: number, picture?: { width: number; xRange: readonly [number, number] }): HeroRun {
  const st = picture ? spacetimeFor(setup, picture.width, rows, picture.xRange) : undefined;
  const solver = createSolver(setup);
  const total = totalSteps(setup);
  const t = new Float64Array(rows);
  const supNorm = new Float64Array(rows);
  let done = 0;
  for (let row = 0; row < rows; row++) {
    const target = Math.round((total * row) / (rows - 1));
    if (target > done) {
      solver.step(target - done);
      done = target;
    }
    const u = solver.snapshot();
    let m = 0;
    for (let j = 0; j < u.re.length; j++) {
      const a = Math.hypot(u.re[j]!, u.im[j]!);
      if (a > m) m = a;
    }
    t[row] = solver.t;
    supNorm[row] = m;
    st?.add(solver.t, u.re, u.im);
  }
  return { setup, spacetime: st, t, supNorm };
}

/** t₀ から t₁ までの max|u| の log-log の傾き（行の値の補間はせず、いちばん近い行を使う） */
export function logLogSlope(run: Pick<HeroRun, "t" | "supNorm">, t0: number, t1: number): number {
  const at = (tt: number) => {
    let best = 0;
    for (let i = 1; i < run.t.length; i++) if (Math.abs(run.t[i]! - tt) < Math.abs(run.t[best]! - tt)) best = i;
    return run.supNorm[best]!;
  };
  return Math.log(at(t1) / at(t0)) / Math.log(t1 / t0);
}
