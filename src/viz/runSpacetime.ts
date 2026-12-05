import { advance, createSolver, displayField, isRealView, startTime, totalSteps, viewRange, type SimSetup } from "../lib/simulation";
import { gridSpacing } from "../solvers/grid";
import { Spacetime } from "./spacetime";

/**
 * 時空図と線グラフの塗りの明るさを |u| にするか（正負の両方の値をとる実数の場）。
 * sine-Gordon のキンク–反キンクやブリーザーは u が負の側にも振れるので、u のままだと半分が黒くなる。
 * 非線形 Klein–Gordon の振動する解と、FPUT 格子の変位も負の側に振れる（モードのエネルギーの割合は 0 以上なので u のまま）。
 */
export function absBrightness(setup: SimSetup): boolean {
  return setup.kind === "sine-gordon" || setup.kind === "klein-gordon" || (setup.kind === "fput" && setup.view === "displacement");
}

/** 設定から時空図のラスタを用意する（横軸は xRange があればその範囲、無ければ区間全体） */
export function spacetimeFor(setup: SimSetup, width: number, height: number, xRange?: readonly [number, number]): Spacetime {
  const g = setup.grid;
  const range = xRange ?? viewRange(setup) ?? [g.xMin, g.xMin + g.length];
  return new Spacetime({
    width,
    height,
    grid: { x0: g.xMin, dx: gridSpacing(g), n: g.n },
    xRange: range,
    tRange: [startTime(setup), setup.tEnd],
    real: isRealView(setup),
    absBrightness: absBrightness(setup),
  });
}

/**
 * ページと同じ設定で solver を最後まで回し、時空図を作る（ビルド時のサムネイル用）。
 * 計算は sim.ts の setup そのままで、行の数だけコマを取り出して並べる。
 * 打ち切りの高さ（stopAt）に達したら、そこから上の行は描かない（格子で解けない先を見せない）。
 * 表示の倍率（KleinGordonSetup の displayScale）があれば、ベンチと同じく掛けてから並べる。
 */
export function runSpacetime(setup: SimSetup, width: number, height: number, xRange?: readonly [number, number]): Spacetime {
  const st = spacetimeFor(setup, width, height, xRange);
  const solver = createSolver(setup);
  const total = totalSteps(setup);
  const add = () => {
    const u = displayField(setup, solver.snapshot(), solver.t);
    st.add(solver.t, u.re, u.im);
  };
  add();
  let done = 0;
  for (let row = 1; row < height; row++) {
    const target = Math.round((total * row) / (height - 1));
    if (target > done) {
      const r = advance(setup, solver, target - done);
      done += r.steps;
      if (r.stopped) {
        add();
        break;
      }
    }
    add();
  }
  return st;
}
