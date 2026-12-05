/// <reference lib="webworker" />
import { kdvEnergy, kdvIntegral, kdvL2, kleinGordonEnergy, mass, relativeDrift, schrodingerEnergy, sineGordonEnergy } from "../lib/conserved";
import { relativeL2Error, supDistance } from "../lib/norms";
import {
  advance,
  axisLabel,
  createSolver,
  displayField,
  fieldColumn,
  fieldLabel,
  hasExactSolution,
  reachedStop,
  isRealView,
  referenceInfo,
  sampleExact,
  sampleInitialPair,
  totalSteps,
  viewRange,
  type SimSetup,
  type SimSolver,
} from "../lib/simulation";
import { FFT } from "../solvers/fft";
import type { SineGordonSolver } from "../solvers/sineGordon";
import { FreeKleinGordon, type CubicKleinGordon } from "../solvers/kleinGordon";
import type { CubicNLS2D } from "../solvers/nls2d";
import type { FputSolver } from "../solvers/fput";
import { absBrightness } from "../viz/runSpacetime";
import { gridPoints, type ComplexField } from "../solvers/grid";
import { loadSim } from "./simModules";
import type { Frame, Plane, WorkerRequest, WorkerResponse } from "./workerProtocol";

declare const self: DedicatedWorkerGlobalScope;

/** 保存量: 名前と、場から値を計算する関数 */
interface Quantity {
  label: string;
  compute: (u: ComplexField) => number;
}

interface State {
  setup: SimSetup;
  solver: SimSolver;
  quantities: Quantity[];
  initialValues: number[];
  stepsDone: number;
  stepsTotal: number;
  /** 打ち切りの高さ（stopAt）に達して止めたか */
  stopped: boolean;
  /** 破線で重ねる線形の解（KleinGordonSetup の linearReference） */
  reference?: FreeKleinGordon;
}

let state: State | undefined;

function formatSci(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v === 0) return "0";
  return v.toExponential(2);
}

function quantitiesFor(setup: SimSetup, solver: SimSolver): Quantity[] {
  if (setup.kind === "nls2d") {
    // 2 次元の場は solver が持つ（snapshot は x 軸の断面だけ）ので、solver から直接計算する
    const nls2 = solver as CubicNLS2D;
    return [
      { label: "質量 ∫|u|² dx dy の相対変化", compute: () => nls2.mass() },
      { label: "エネルギーの相対変化", compute: () => nls2.energy() },
    ];
  }
  if (setup.kind === "fput") {
    // 格子の状態（変位と運動量）は solver が持つ（snapshot は画面に出す場だけ）ので、solver から直接計算する
    const lattice = solver as FputSolver;
    return [{ label: "全エネルギー H の相対変化", compute: () => lattice.energy() }];
  }
  const fft = new FFT(setup.grid.n);
  if (setup.kind === "sine-gordon") {
    // エネルギーには u_t も要るので、solver から直接読む（snapshot は u だけ）
    const sg = solver as SineGordonSolver;
    return [
      {
        label: "エネルギー E の相対変化",
        compute: (u) => sineGordonEnergy(setup.grid, u.re, sg.velocity(), setup.winding ?? 0, fft),
      },
    ];
  }
  if (setup.kind === "klein-gordon") {
    // エネルギーには u_t も要るので、solver から直接読む（snapshot は u だけ）
    const kg = solver as CubicKleinGordon;
    return [
      {
        label: "エネルギー E の相対変化",
        compute: (u) => kleinGordonEnergy(setup.grid, u.re, kg.velocity(), setup.lambda, fft),
      },
    ];
  }
  if (setup.kind === "kdv") {
    return [
      { label: "∫u dx の変化", compute: (u) => kdvIntegral(setup.grid, u.re) },
      { label: "∫u² dx の相対変化", compute: (u) => kdvL2(setup.grid, u.re) },
      { label: "エネルギー H の相対変化", compute: (u) => kdvEnergy(setup.grid, u.re, fft) },
    ];
  }
  if (setup.kind === "linear") {
    // 各 Fourier 係数の大きさが保たれるので、質量 ∫|u|² が保存される
    return [{ label: "質量 ∫|u|² の相対変化", compute: (u) => mass(setup.grid, u) }];
  }
  return [
    { label: "質量 ∫|u|² の相対変化", compute: (u) => mass(setup.grid, u) },
    { label: "エネルギーの相対変化", compute: (u) => schrodingerEnergy(setup.grid, u, setup.equation, fft) },
  ];
}

function post(msg: WorkerResponse): void {
  const transfer: Transferable[] = [];
  if (msg.type === "ready" || msg.type === "frame") {
    const f = msg.frame;
    transfer.push(f.re.buffer, f.im.buffer);
    if (f.exactRe) transfer.push(f.exactRe.buffer);
    if (f.exactIm) transfer.push(f.exactIm.buffer);
    if (f.plane) transfer.push(f.plane.re.buffer, f.plane.im.buffer);
  }
  if (msg.type === "ready") transfer.push(msg.x.buffer);
  self.postMessage(msg, transfer);
}

function makeFrame(s: State): Frame {
  const { setup, solver } = s;
  const u = solver.snapshot();
  const exact = s.reference
    ? { re: s.reference.values(solver.t), im: new Float64Array(setup.grid.n) }
    : sampleExact(setup, solver.t);
  const stats = s.quantities.map((q, i) => {
    const v = q.compute(u);
    const v0 = s.initialValues[i]!;
    // ∫u dx は 0 に近いこともあるので、KdV では絶対的な変化を出す
    const d = setup.kind === "kdv" && i === 0 ? Math.abs(v - v0) : relativeDrift(v, v0);
    return { label: q.label, value: formatSci(d) };
  });
  if (exact && setup.kind === "nls2d") {
    const ex = setup.exact!;
    stats.push({ label: "厳密解との相対 L² 誤差（2 次元）", value: formatSci((solver as CubicNLS2D).relativeErrorTo((x, y) => ex(x, y, solver.t))) });
  } else if (exact && !s.reference) {
    // sine-Gordon のブリーザーは u ≡ 0 になる時刻があり、相対誤差は割る数が 0 に近づくので、最大誤差（絶対値）を出す
    if (setup.kind === "sine-gordon") stats.push({ label: "厳密解との最大誤差", value: formatSci(supDistance(u, exact)) });
    else stats.push({ label: "厳密解との相対 L² 誤差", value: formatSci(relativeL2Error(setup.grid, u, exact)) });
  }
  if (setup.kind === "schrodinger" && setup.checks) {
    for (const c of setup.checks) stats.push({ label: c.label, value: formatSci(Math.abs(c.compute(u, solver.t))) });
  }
  if (setup.kind === "nls2d" && setup.checks) {
    for (const c of setup.checks) stats.push({ label: c.label, value: formatSci(Math.abs(c.compute(solver as CubicNLS2D, solver.t))) });
  }
  const markers = [...(setup.markers?.(solver.t) ?? [])];
  if (s.stopped && (setup.kind === "schrodinger" || setup.kind === "nls2d")) {
    markers.push({ x: peakPosition(setup.grid, u), label: `max|u| ≥ ${setup.stopAt} で打ち切り（この先は格子で解けない）` });
  }
  // 表示の倍率（displayScale）は、保存量と誤差を計算したあとに掛ける
  const shownU = displayField(setup, u, solver.t);
  const shownExact = exact && displayField(setup, exact, solver.t);
  return {
    t: solver.t,
    re: shownU.re,
    im: shownU.im,
    exactRe: shownExact?.re,
    exactIm: shownExact?.im,
    stats,
    markers: markers.length > 0 ? markers : undefined,
    done: s.stopped || s.stepsDone >= s.stepsTotal,
    plane: setup.kind === "nls2d" ? planeOf(solver as CubicNLS2D, setup.xRange) : undefined,
  };
}

/** 平面の図の一辺の標本数の上限（これを超えるときは格子点を間引く） */
const PLANE_MAX = 160;

/**
 * 2 次元の場のうち、横軸の表示範囲（xRange。省略時は区間全体）の正方形 [lo, hi]² に入る格子点を、
 * 一辺 PLANE_MAX 以下になるよう等間隔に間引いて取り出す（表示のためだけ。計算には使わない）。
 */
function planeOf(solver: CubicNLS2D, range?: readonly [number, number]): Plane {
  const n = solver.n;
  const x = gridPoints(solver.grid);
  const h = x[1]! - x[0]!;
  const lo = range ? range[0] : x[0]!;
  const hi = range ? range[1] : x[n - 1]! + h;
  let first = Math.max(0, Math.ceil((lo - x[0]!) / h - 1e-9));
  let last = Math.min(n - 1, Math.floor((hi - x[0]!) / h + 1e-9));
  if (last < first) [first, last] = [0, n - 1];
  const count = last - first + 1;
  const stride = Math.max(1, Math.ceil(count / PLANE_MAX));
  const m = Math.floor((count - 1) / stride) + 1;
  const re = new Float32Array(m * m);
  const im = new Float32Array(m * m);
  for (let ky = 0; ky < m; ky++) {
    const row = (first + ky * stride) * n;
    for (let kx = 0; kx < m; kx++) {
      const j = row + first + kx * stride;
      re[ky * m + kx] = solver.re[j]!;
      im[ky * m + kx] = solver.im[j]!;
    }
  }
  return { m, lo: x[first]!, step: stride * h, re, im };
}

/** |u| が最大になる格子点の位置 */
function peakPosition(grid: SimSetup["grid"], u: ComplexField): number {
  const x = gridPoints(grid);
  let jMax = 0;
  let m = -1;
  for (let j = 0; j < x.length; j++) {
    const v = u.re[j]! * u.re[j]! + u.im[j]! * u.im[j]!;
    if (v > m) {
      m = v;
      jMax = j;
    }
  }
  return x[jMax]!;
}

function autoRange(setup: SimSetup): readonly [number, number] {
  if (setup.yRange) return setup.yRange;
  const x = gridPoints(setup.grid);
  let m = 0;
  for (const xi of x) {
    if (setup.kind === "fput") {
      m = Math.max(m, Math.abs(setup.initial(Math.round(xi))[0]));
    } else if (setup.kind === "kdv") {
      m = Math.max(m, Math.abs(setup.initial(xi)));
    } else if (setup.kind === "sine-gordon" || setup.kind === "klein-gordon") {
      m = Math.max(m, Math.abs(setup.initial(xi)[0]));
    } else if (setup.kind === "nls2d") {
      const [a, b] = setup.initial(xi, 0);
      m = Math.max(m, Math.hypot(a, b));
    } else {
      const [a, b] = setup.initial(xi);
      m = Math.max(m, Math.hypot(a, b));
    }
  }
  const top = m > 0 ? m * 1.15 : 1;
  return [-top, top];
}

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const req = ev.data;
  try {
    if (req.type === "init") {
      const def = await loadSim(req.slug);
      const setup = def.setup(req.params);
      const solver: SimSolver = createSolver(setup);
      const quantities = quantitiesFor(setup, solver);
      const u0 = solver.snapshot();
      state = {
        setup,
        solver,
        quantities,
        initialValues: quantities.map((q) => q.compute(u0)),
        stepsDone: 0,
        stepsTotal: totalSteps(setup),
        stopped: reachedStop(setup, solver),
      };
      if (setup.kind === "klein-gordon" && setup.linearReference) {
        const [first, firstVelocity] = sampleInitialPair(setup.grid, setup.initial);
        state.reference = new FreeKleinGordon(setup.grid, first, firstVelocity);
      }
      post({
        type: "ready",
        requestId: req.requestId,
        x: gridPoints(setup.grid),
        tEnd: setup.tEnd,
        dt: setup.dt,
        n: setup.grid.n,
        yRange: autoRange(setup),
        xRange: viewRange(setup),
        hasExact: hasExactSolution(setup),
        reference: referenceInfo(setup),
        real: isRealView(setup),
        fieldLabel: fieldLabel(setup),
        xLabel: axisLabel(setup),
        fieldColumn: fieldColumn(setup),
        absBrightness: absBrightness(setup),
        showRe: setup.kind === "linear" && setup.view !== "re" && setup.showRe === true,
        frame: makeFrame(state),
      });
    } else if (req.type === "advance") {
      if (!state) throw new Error("init より前に advance が来た");
      const wanted = state.stopped ? 0 : Math.min(state.setup.stepsPerFrame, state.stepsTotal - state.stepsDone);
      const { steps, stopped } = advance(state.setup, state.solver, wanted);
      state.stepsDone += steps;
      state.stopped ||= stopped;
      post({ type: "frame", requestId: req.requestId, frame: makeFrame(state) });
    }
  } catch (e) {
    post({ type: "error", requestId: req.requestId, message: e instanceof Error ? e.message : String(e) });
  }
};
