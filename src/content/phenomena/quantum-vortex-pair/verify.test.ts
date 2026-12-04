import { describe, expect, it } from "vitest";
import { createSolver, defaultParams, totalSteps, type Schrodinger2DSetup } from "../../../lib/simulation";
import { gridPoints } from "../../../solvers/grid";
import type { CubicNLS2D } from "../../../solvers/nls2d";
import { presetValues } from "../../../site/presets";
import presets from "./presets";
import sim, { DT, LENGTH, N, PROFILE, T_END, X0, Y_CENTER, pairVortices } from "./sim";
import { findVortices, pairSpeedTorus, theta1, torusPhase, vortexInitial, vortexProfile, type Vortex } from "./vortex";

/** 2 次元の計算は重いので、テストごとの上限を長めにする（CI では他のページの検証と CPU を分け合う） */
const LONG = 900_000;

/** ページの設定（格子点の数・時間刻み・終わりの時刻は変えられる） */
function setupFor(d: number, opts: { n?: number; dt?: number; tEnd?: number } = {}): Schrodinger2DSetup {
  const base = sim.setup({ ...defaultParams(sim), d });
  return {
    ...base,
    grid: { ...base.grid, n: opts.n ?? base.grid.n },
    dt: opts.dt ?? base.dt,
    tEnd: opts.tEnd ?? base.tEnd,
  };
}

/** H = ∫|∇u|² + ½(|u|² − 1)²（背景 |u| = 1 からのエネルギー。solver の ∫|∇u|² + ½∫|u|⁴ と質量の定数倍だけ違う） */
function energy(s: CubicNLS2D): number {
  return s.gradientNormSquared() + 0.5 * (s.l4Power4() - 2 * s.mass()) + 0.5 * LENGTH * LENGTH;
}

interface Sample {
  t: number;
  vortices: Vortex[];
  /** 平面全体の min |u| と、その点の x */
  minAbs: number;
  minX: number;
}

interface Run {
  samples: Sample[];
  massDrift: number;
  energyDrift: number;
}

/** 時刻 1 ごとに渦の位置・min|u|、保存量のずれを記録する */
function run(setup: Schrodinger2DSetup): Run {
  const s = createSolver(setup);
  const m0 = s.mass();
  const e0 = energy(s);
  const x = gridPoints(setup.grid);
  const n = setup.grid.n;
  const every = Math.round(1 / setup.dt);
  const total = totalSteps(setup);
  const samples: Sample[] = [];
  let massDrift = 0;
  let energyDrift = 0;
  for (let k = 0; ; k++) {
    if (k % every === 0) {
      let m = Infinity;
      let jm = 0;
      for (let j = 0; j < n * n; j++) {
        const v = s.re[j]! * s.re[j]! + s.im[j]! * s.im[j]!;
        if (v < m) {
          m = v;
          jm = j;
        }
      }
      samples.push({ t: s.t, vortices: findVortices(s), minAbs: Math.sqrt(m), minX: x[jm % n]! });
      massDrift = Math.max(massDrift, Math.abs(s.mass() - m0) / m0);
      energyDrift = Math.max(energyDrift, Math.abs(energy(s) - e0) / e0);
    }
    if (k >= total) break;
    s.step(1);
  }
  return { samples, massDrift, energyDrift };
}

const cache = new Map<string, Run>();
function cached(d: number, opts: { n?: number; dt?: number; tEnd?: number } = {}): Run {
  const key = JSON.stringify([d, opts.n ?? N, opts.dt ?? DT, opts.tEnd ?? T_END]);
  let r = cache.get(key);
  if (!r) {
    r = run(setupFor(d, opts));
    cache.set(key, r);
  }
  return r;
}

/** 渦（+1）と反渦（−1）がちょうど 1 つずつのとき、その組 */
function pair(s: Sample): { plus: Vortex; minus: Vortex } | undefined {
  if (s.vortices.length !== 2) return undefined;
  const plus = s.vortices.find((v) => v.s === 1);
  const minus = s.vortices.find((v) => v.s === -1);
  return plus && minus ? { plus, minus } : undefined;
}

interface Motion {
  /** t ∈ [10, tEnd] で当てはめた対の中心の x の速さ */
  speed: number;
  /** 同じ区間の間隔 y₊ − y₋ の平均と、ばらつき（最大 − 最小） */
  separation: number;
  spread: number;
  /** 測った間隔での点渦の理論値（周期の箱の補正つき） */
  theory: number;
}

/** t ≥ 10 の対の中心の x を最小二乗で直線に当てはめた傾き（初期値の作り方による最初の音波が出たあと） */
function motion(r: Run, tTo = Infinity): Motion {
  const rows = r.samples.filter((s) => s.t >= 10 - 1e-9 && s.t <= tTo + 1e-9).map((s) => ({ t: s.t, p: pair(s) }));
  if (rows.some((row) => !row.p)) throw new Error("t ≥ 10 で渦の対が 1 組になっていない時刻がある");
  const t = rows.map((row) => row.t);
  const xc = rows.map((row) => (row.p!.plus.x + row.p!.minus.x) / 2);
  const sep = rows.map((row) => row.p!.plus.y - row.p!.minus.y);
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const mt = mean(t);
  const mx = mean(xc);
  let num = 0;
  let den = 0;
  for (let i = 0; i < t.length; i++) {
    num += (t[i]! - mt) * (xc[i]! - mx);
    den += (t[i]! - mt) ** 2;
  }
  const separation = mean(sep);
  return { speed: num / den, separation, spread: Math.max(...sep) - Math.min(...sep), theory: pairSpeedTorus(separation, LENGTH) };
}

/** 時刻 t の標本 */
function at(r: Run, t: number): Sample {
  const s = r.samples.find((q) => Math.abs(q.t - t) < 1e-6);
  if (!s) throw new Error(`t = ${t} の標本が無い`);
  return s;
}

/** 二つの計算の、時刻 t の渦の位置の差の最大 */
function positionDifference(a: Run, b: Run, t: number): number {
  const pa = pair(at(a, t));
  const pb = pair(at(b, t));
  if (!pa || !pb) throw new Error(`t = ${t} で渦の対が 1 組でない`);
  return Math.max(
    Math.hypot(pa.plus.x - pb.plus.x, pa.plus.y - pb.plus.y),
    Math.hypot(pa.minus.x - pb.minus.x, pa.minus.y - pb.minus.y),
  );
}

/** 渦が初めて 0 個になった時刻（ならなければ NaN） */
function vanishTime(r: Run): number {
  return r.samples.find((s) => s.vortices.length === 0)?.t ?? Number.NaN;
}

describe("quantum-vortex-pair", () => {
  it("部品: 渦の振幅 f、テータ関数の位相の周期性、点渦の対の速さの式", () => {
    const f = vortexProfile();
    console.info(`f'(0) = ${f.slope0.toFixed(5)}, f(1) = ${f.value(1).toFixed(5)}, f(2) = ${f.value(2).toFixed(5)}, f(5) = ${f.value(5).toFixed(5)}, 残差 ${f.residual.toExponential(2)}`);
    // 差分の Newton 法（実装メモの独立な計算 f'(0) = 0.5832、f(1) = 0.5201、f(2) = 0.8050、f(5) = 0.9766 と同じ）
    expect(f.residual).toBeLessThan(1e-10);
    expect(Math.abs(f.slope0 - 0.5832)).toBeLessThan(2e-4);
    expect(Math.abs(f.value(1) - 0.5201)).toBeLessThan(2e-4);
    expect(Math.abs(f.value(2) - 0.805)).toBeLessThan(2e-4);
    expect(Math.abs(f.value(5) - 0.9766)).toBeLessThan(2e-4);
    // 遠方の展開 f ≈ 1 − 1/(2r²) − 9/(8r⁴)
    expect(Math.abs(f.value(20) - (1 - 1 / 800 - 9 / (8 * 20 ** 4)))).toBeLessThan(1e-5);
    // ϑ₁ の擬周期性 ϑ₁(w + π) = −ϑ₁(w)、ϑ₁(w + iπ) = −q⁻¹ e^{−2iw} ϑ₁(w)
    const [a, b] = [0.37, 0.21];
    const t0 = theta1(a, b);
    const t1 = theta1(a + Math.PI, b);
    expect(Math.hypot(t1[0] + t0[0], t1[1] + t0[1])).toBeLessThan(1e-13);
    const t2 = theta1(a, b + Math.PI);
    // −q⁻¹ e^{−2iw} = −e^{π} e^{2b} (cos 2a − i sin 2a)
    const k = -Math.exp(Math.PI + 2 * b);
    const er = k * (Math.cos(2 * a) * t0[0] + Math.sin(2 * a) * t0[1]);
    const ei = k * (Math.cos(2 * a) * t0[1] - Math.sin(2 * a) * t0[0]);
    expect(Math.hypot(t2[0] - er, t2[1] - ei) / Math.hypot(er, ei)).toBeLessThan(1e-12);
    // 位相は周期の正方形の端で合う（e^{iΘ} が連続）。渦の位置の和 Σ s_j x_j ≠ 0 の 4 つの渦でも確かめる
    const configs: Vortex[][] = [pairVortices(8), pairVortices(3), [
      { x: 10.3, y: 5.1, s: 1 }, { x: -20.7, y: 30.2, s: 1 }, { x: 3.3, y: -40.9, s: -1 }, { x: -50.1, y: -2.2, s: -1 },
    ]];
    let mismatch = 0;
    for (const vs of configs) {
      for (let i = 0; i <= 64; i++) {
        const c = -LENGTH / 2 + (i * LENGTH) / 64;
        const dy = torusPhase(vs, LENGTH, c, LENGTH / 2) - torusPhase(vs, LENGTH, c, -LENGTH / 2);
        const dx = torusPhase(vs, LENGTH, LENGTH / 2, c) - torusPhase(vs, LENGTH, -LENGTH / 2, c);
        mismatch = Math.max(mismatch, Math.abs(Math.atan2(Math.sin(dy), Math.cos(dy))), Math.abs(Math.atan2(Math.sin(dx), Math.cos(dx))));
      }
    }
    console.info(`位相の端でのずれ ${mismatch.toExponential(2)}`);
    expect(mismatch).toBeLessThan(1e-10);
    // 各渦のまわりで位相が s_j · 2π 回る（半径 1 の円を 400 等分して位相差を足す）
    for (const v of configs[2]!) {
      let w = 0;
      let prev = torusPhase(configs[2]!, LENGTH, v.x + 1, v.y);
      for (let i = 1; i <= 400; i++) {
        const th = (2 * Math.PI * i) / 400;
        const cur = torusPhase(configs[2]!, LENGTH, v.x + Math.cos(th), v.y + Math.sin(th));
        w += Math.atan2(Math.sin(cur - prev), Math.cos(cur - prev));
        prev = cur;
      }
      expect(Math.abs(w - 2 * Math.PI * v.s)).toBeLessThan(1e-9);
    }
    // 点渦の対の速さ: L → ∞ で 2/d。L = 128 では d = 8、12、16 で 0.25306、0.17123、0.13104
    for (const d of [4, 8, 16]) expect(Math.abs(pairSpeedTorus(d, 1e5) * d / 2 - 1)).toBeLessThan(1e-6);
    expect(pairSpeedTorus(8, LENGTH)).toBeCloseTo(0.25306, 5);
    expect(pairSpeedTorus(12, LENGTH)).toBeCloseTo(0.17123, 5);
    expect(pairSpeedTorus(16, LENGTH)).toBeCloseTo(0.13104, 5);
  });

  it("初期値: 渦は置いた場所に 1 つずつ見つかり、|u| は芯で 0 に近く、遠くで 1", () => {
    for (const d of [3, 8, 16]) {
      const s = createSolver(setupFor(d));
      const vs = findVortices(s);
      expect(vs.length).toBe(2);
      const p = pair({ t: 0, vortices: vs, minAbs: 0, minX: 0 })!;
      expect(Math.hypot(p.plus.x - X0, p.plus.y - (Y_CENTER + d / 2))).toBeLessThan(0.05);
      expect(Math.hypot(p.minus.x - X0, p.minus.y - (Y_CENTER - d / 2))).toBeLessThan(0.05);
    }
    const u = vortexInitial(PROFILE, pairVortices(8), LENGTH);
    expect(Math.hypot(...u(X0, Y_CENTER + 4))).toBeLessThan(1e-12);
    expect(Math.abs(Math.hypot(...u(50, 50)) - 1)).toBeLessThan(1e-3);
  });

  it("[保存量] d₀ = 8（既定値）で t = 60 まで、質量の相対的なずれ 1e-12 未満、H の相対的なずれ 1e-6 未満。Δt を半分にすると H のずれは約 1/4（2 次）", () => {
    const base = cached(8);
    const half = cached(8, { dt: DT / 2 });
    const ratio = base.energyDrift / half.energyDrift;
    console.info(`質量 ${base.massDrift.toExponential(2)}、H ${base.energyDrift.toExponential(2)}（Δt/2 で ${half.energyDrift.toExponential(2)}、比 ${ratio.toFixed(2)}）`);
    expect(base.massDrift).toBeLessThan(1e-12);
    expect(base.energyDrift).toBeLessThan(1e-6);
    expect(ratio).toBeGreaterThan(3.5);
    expect(ratio).toBeLessThan(4.5);
    // 範囲の端と「やってみる」の設定でも
    for (const d of [3, 4, 16]) {
      const r = cached(d);
      console.info(`d₀ = ${d}: 質量 ${r.massDrift.toExponential(2)}、H ${r.energyDrift.toExponential(2)}`);
      expect(r.massDrift).toBeLessThan(1e-12);
      expect(r.energyDrift).toBeLessThan(1e-5);
    }
  }, LONG);

  it("[収束] d₀ = 8: Δt を半分にしても t = 60 の渦の位置は 1e-3 以内。格子点を倍・Δt を 1/4 にしても t = 10・20 の位置は 1e-2 以内、t ∈ [10, 20] の速さは 0.5% 以内で揃う", () => {
    const base = cached(8);
    const half = cached(8, { dt: DT / 2 });
    const fine = cached(8, { n: 2 * N, dt: DT / 4, tEnd: 20 });
    const dHalf = positionDifference(base, half, 60);
    const dFine10 = positionDifference(base, fine, 10);
    const dFine20 = positionDifference(base, fine, 20);
    console.info(`位置の差: Δt/2 で t = 60 に ${dHalf.toExponential(2)}、(2N, Δt/4) で t = 10 に ${dFine10.toExponential(2)}、t = 20 に ${dFine20.toExponential(2)}`);
    expect(dHalf).toBeLessThan(1e-3);
    expect(dFine10).toBeLessThan(1e-2);
    expect(dFine20).toBeLessThan(1e-2);
    const sBase = motion(base, 20).speed;
    const sFine = motion(fine, 20).speed;
    console.info(`t ∈ [10, 20] の速さ: (N, Δt) で ${sBase.toFixed(5)}、(2N, Δt/4) で ${sFine.toFixed(5)}、相対差 ${Math.abs(sFine / sBase - 1).toExponential(2)}`);
    expect(Math.abs(sFine / sBase - 1)).toBeLessThan(5e-3);
    // 渦は途中で増えも減りもしない（偽の渦が現れない）
    for (const r of [base, half, fine]) for (const s of r.samples) expect(s.vortices.length).toBe(2);
  }, LONG);

  it("[収束] 対の速さは、測った間隔での点渦の理論値（周期の箱の補正つき）と d₀ = 12 で 1% 以内、d₀ = 8 で 3% 以内。Δt を半分にしても速さは 1e-4 以内で同じ", () => {
    const m8 = motion(cached(8));
    const m8h = motion(cached(8, { dt: DT / 2 }));
    const m12 = motion(cached(12));
    for (const [name, m] of [["d₀ = 8", m8], ["d₀ = 8（Δt/2）", m8h], ["d₀ = 12", m12]] as const) {
      console.info(`${name}: 速さ ${m.speed.toFixed(5)}、間隔 ${m.separation.toFixed(3)}（ばらつき ${m.spread.toFixed(3)}）、理論値 ${m.theory.toFixed(5)}、比 ${(m.speed / m.theory).toFixed(4)}`);
    }
    expect(Math.abs(m12.speed / m12.theory - 1)).toBeLessThan(0.01);
    expect(Math.abs(m8.speed / m8.theory - 1)).toBeLessThan(0.03);
    expect(Math.abs(m8h.speed - m8.speed)).toBeLessThan(1e-4);
    // 間隔は t ≥ 10 でほぼ一定（ばらつき 0.1 未満）。最初の音波で少し縮む
    expect(m8.spread).toBeLessThan(0.1);
    expect(m12.spread).toBeLessThan(0.1);
    expect(m8.separation).toBeLessThan(8);
    expect(m12.separation).toBeLessThan(12);
  }, LONG);

  it("[収束] d₀ = 3 では渦が t ≤ 5 で消え、t = 60 まで現れない。格子点を倍・Δt を 1/4 にしても、Δt を半分にしても同じ", () => {
    const base = cached(3);
    const half = cached(3, { dt: DT / 2 });
    const fine = cached(3, { n: 2 * N, dt: DT / 4, tEnd: 10 });
    for (const [name, r] of [["(N, Δt)", base], ["(N, Δt/2)", half], ["(2N, Δt/4)", fine]] as const) {
      const tv = vanishTime(r);
      console.info(`d₀ = 3 ${name}: 渦が消えた時刻（1 刻みで見て）${tv}`);
      expect(tv).toBeLessThanOrEqual(5);
      for (const s of r.samples) if (s.t >= tv) expect(s.vortices.length).toBe(0);
    }
    // あとに残る密度のくぼみ（稀薄パルス）は +x の向きに進む。その位置は Δt を半分にしても格子 1 つぶん以内
    const b60 = at(base, 60);
    const h60 = at(half, 60);
    console.info(`くぼみの底: t = 10 で |u| = ${at(base, 10).minAbs.toFixed(3)}（x = ${at(base, 10).minX}）、t = 60 で |u| = ${b60.minAbs.toFixed(3)}（x = ${b60.minX}）。Δt/2 で x = ${h60.minX}`);
    expect(b60.minX).toBeGreaterThan(at(base, 10).minX + 30);
    expect(Math.abs(b60.minX - h60.minX)).toBeLessThanOrEqual(LENGTH / N + 1e-9);
    expect(b60.minAbs).toBeLessThan(0.5);
  }, LONG);

  const byLabel = (label: string) => presets.find((p) => p.label === label)!;

  it("[やってみる] 間隔を倍の 16 に", () => {
    const p = presetValues(byLabel("間隔を倍の 16 に"), defaultParams(sim));
    expect(p.d).toBe(16);
    const m8 = motion(cached(8));
    const m16 = motion(cached(16));
    console.info(`速さ: d₀ = 8 で ${m8.speed.toFixed(4)}、d₀ = 16 で ${m16.speed.toFixed(4)}、比 ${(m16.speed / m8.speed).toFixed(4)}`);
    console.info(`d₀ = 16: 速さ ${m16.speed.toFixed(5)}、間隔 ${m16.separation.toFixed(3)}、理論値 ${m16.theory.toFixed(5)}、比 ${(m16.speed / m16.theory).toFixed(4)}`);
    expect(Math.abs(m8.speed - 0.264)).toBeLessThan(0.0015);
    expect(Math.abs(m16.speed - 0.132)).toBeLessThan(0.0015);
    expect(Math.abs(m16.speed / m8.speed - 0.5)).toBeLessThan(0.005);
    for (const s of cached(16).samples) expect(s.vortices.length).toBe(2);
  }, LONG);

  it("[やってみる] 間隔 4 まで縮める", () => {
    const p = presetValues(byLabel("間隔 4 まで縮める"), defaultParams(sim));
    expect(p.d).toBe(4);
    const r = cached(4);
    for (const s of r.samples) expect(s.vortices.length).toBe(2);
    const m = motion(r);
    console.info(`d₀ = 4: 速さ ${m.speed.toFixed(4)}、間隔 ${m.separation.toFixed(3)}、理論値 ${m.theory.toFixed(4)}、比 ${(m.speed / m.theory).toFixed(4)}`);
    expect(Math.abs(m.speed - 0.62)).toBeLessThan(0.005);
    expect(m.speed / m.theory).toBeGreaterThan(1.03);
    expect(m.speed / m.theory).toBeLessThan(1.07);
  }, LONG);

  it("[やってみる] 間隔 3: 渦が消える", () => {
    const p = presetValues(byLabel("間隔 3: 渦が消える"), defaultParams(sim));
    expect(p.d).toBe(3);
    const r = cached(3);
    expect(vanishTime(r)).toBeLessThanOrEqual(5);
    expect(at(r, 60).vortices.length).toBe(0);
    // 密度のくぼみが残る（底の |u| は 1 よりはっきり小さい）
    for (const t of [10, 30, 60]) expect(at(r, t).minAbs).toBeLessThan(0.5);
  }, LONG);
});
