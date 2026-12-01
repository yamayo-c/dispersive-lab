import { describe, expect, it } from "vitest";
import { kdvEnergy, kdvIntegral, kdvL2, relativeDrift } from "../../../lib/conserved";
import { relativeL2Error } from "../../../lib/norms";
import { createSolver, defaultParams, sampleExact, totalSteps, type KdvSetup } from "../../../lib/simulation";
import { FFT, wavenumbers } from "../../../solvers/fft";
import { gridPoints, makeGrid } from "../../../solvers/grid";
import presets from "./presets";
import sim, { X0, isReflectionless, kappas, sOf } from "./sim";

const cache = new Map<string, ReturnType<typeof runUncached>>();

/** ページと同じ設定（格子点の数・時間刻み・終わりの時刻は変えられる）で計算する（同じ設定の結果は使い回す） */
function run(A: number, opts: { n?: number; dtFactor?: number; tEnd?: number } = {}) {
  const key = JSON.stringify([A, opts.n, opts.dtFactor, opts.tEnd]);
  let r = cache.get(key);
  if (!r) {
    r = runUncached(A, opts);
    cache.set(key, r);
  }
  return r;
}

function runUncached(A: number, opts: { n?: number; dtFactor?: number; tEnd?: number }) {
  const base = sim.setup({ A }) as KdvSetup;
  const setup: KdvSetup = {
    ...base,
    grid: makeGrid(opts.n ?? base.grid.n, base.grid.length),
    dt: base.dt * (opts.dtFactor ?? 1),
    tEnd: opts.tEnd ?? base.tEnd,
  };
  const solver = createSolver(setup);
  const u0 = solver.values();
  solver.step(totalSteps(setup));
  return { A, setup, t: solver.t, u0, u: solver.values() };
}

type Run = ReturnType<typeof run>;

function errorAt(r: Run): number {
  const z = new Float64Array(r.u.length);
  return relativeL2Error(r.setup.grid, { re: r.u, im: z }, sampleExact(r.setup, r.t)!);
}

/** 格子上の値 u を Fourier 補間した関数の、x ≈ guess の近くの極大（u'(x) = 0 を Newton 法で解く） */
function refinePeak(r: Run, u: Float64Array, j0: number) {
  const { grid } = r.setup;
  const x = gridPoints(grid);
  const re = u.slice();
  const im = new Float64Array(grid.n);
  new FFT(grid.n).forward(re, im);
  const k = wavenumbers(grid.n, grid.length);
  k[grid.n / 2] = 0;
  const evalDerivs = (y: number) => {
    let v = 0;
    let d1 = 0;
    let d2 = 0;
    for (let j = 0; j < grid.n; j++) {
      const th = k[j]! * (y - grid.xMin);
      const c = Math.cos(th);
      const s = Math.sin(th);
      const a = re[j]! * c - im[j]! * s;
      const b = re[j]! * s + im[j]! * c;
      v += a;
      d1 += -k[j]! * b;
      d2 += -k[j]! * k[j]! * a;
    }
    return [v / grid.n, d1 / grid.n, d2 / grid.n] as const;
  };
  let y = x[j0]!;
  for (let it = 0; it < 30; it++) {
    const [, d1, d2] = evalDerivs(y);
    const dy = -d1 / d2;
    y += dy;
    if (Math.abs(dy) < 1e-13) break;
  }
  return { x: y, height: evalDerivs(y)[0] };
}

/**
 * 初期値の中心 X0 より右にある山（格子上の極大）のうち、高さが threshold を超えるものを、高い順に返す。
 * 位置と高さは Fourier 補間した関数の極大で測る。
 */
function peaks(r: Run, u: Float64Array, threshold: number) {
  const x = gridPoints(r.setup.grid);
  const n = u.length;
  const out: { x: number; height: number }[] = [];
  for (let j = 1; j < n - 1; j++) {
    if (x[j]! <= X0) continue;
    if (u[j]! > u[j - 1]! && u[j]! >= u[j + 1]! && u[j]! > threshold) out.push(refinePeak(r, u, j));
  }
  return out.sort((a, b) => b.height - a.height);
}

/** 予言の高さ 2κ² のうち、κ ≥ 0.5（高さ 0.5 以上）のもの。数えるのはこれだけ */
function countable(A: number): number[] {
  return kappas(A)
    .filter((k) => k >= 0.5)
    .map((k) => 2 * k * k);
}

/** 数える山の閾値: 数える予言の高さの最小値の半分 */
function thresholdFor(A: number): number {
  const h = countable(A);
  return 0.5 * h[h.length - 1]!;
}

/** u の最小値（放射は u < 0 の谷を作る） */
function minimum(u: Float64Array): number {
  let m = Infinity;
  for (const v of u) m = Math.min(m, v);
  return m;
}

const LONG = 180_000;

describe("逆散乱でソリトンの個数を予言する", () => {
  it("予言の式: A = s(s+1) の s と κ_n = s − n + 1", () => {
    expect(sOf(2)).toBeCloseTo(1, 14);
    expect(sOf(6)).toBeCloseTo(2, 14);
    expect(sOf(12)).toBeCloseTo(3, 14);
    const h12 = kappas(12).map((k) => 2 * k * k);
    expect(h12.length).toBe(3);
    [18, 8, 2].forEach((h, i) => expect(h12[i]!).toBeCloseTo(h, 12));
    expect(kappas(10).length).toBe(3);
    expect(kappas(4).length).toBe(2);
    expect(kappas(1).length).toBe(1);
    // A = 6.25 は 6 をわずかに超えるので、3 つめの κ = (√26 − 5)/2 ≈ 0.0495（高さ 0.0049）が現れる
    expect(kappas(6.25).length).toBe(3);
    expect(kappas(6.25)[2]!).toBeCloseTo((Math.sqrt(26) - 5) / 2, 12);
    // A = 10: 高さ 14.5969, 5.7906, 0.9844 / A = 4: 4.8769, 0.6307 / A = 1: 0.7639
    const h10 = kappas(10).map((k) => 2 * k * k);
    [14.5969, 5.7906, 0.9844].forEach((h, i) => expect(h10[i]!).toBeCloseTo(h, 3));
    const h4 = kappas(4).map((k) => 2 * k * k);
    [4.8769, 0.6307].forEach((h, i) => expect(h4[i]!).toBeCloseTo(h, 3));
    expect(2 * kappas(1)[0]! ** 2).toBeCloseTo(0.7639, 3);
    for (const A of [2, 6, 12]) expect(isReflectionless(A)).toBe(true);
    for (const A of [1, 4, 10, 6.25]) expect(isReflectionless(A)).toBe(false);
    // s が整数なら Σ (16/3)κ³ = (16/3)(s(s+1)/2)² = 4A²/3、そうでなければ小さい
    for (const A of [2, 6, 12]) {
      const share = kappas(A).reduce((a, k) => a + (16 / 3) * k ** 3, 0);
      expect(share).toBeCloseTo((4 / 3) * A * A, 10);
    }
    for (const A of [0.5, 1, 4, 6.25, 10]) {
      const share = kappas(A).reduce((a, k) => a + (16 / 3) * k ** 3, 0);
      expect(share).toBeLessThan((4 / 3) * A * A - 1e-3);
    }
  });

  it("[厳密解] Schrödinger 作用素 −∂² − A sech² x の固有値を差分法で数値計算すると、−κ_n²（κ_n = s − n + 1）と一致する", () => {
    // 区間 [−30, 30]、刻み h = 0.005 の 2 階差分（両端で ψ = 0）。対称 3 重対角行列の λ より小さい固有値の個数を
    // Sturm 列（LDLᵀ 分解の負のピボットの数）で数え、二分法で固有値を求める
    const h = 0.005;
    const m = Math.round(60 / h) - 1;
    const off = 1 / (h * h);
    const countBelow = (V: Float64Array, lambda: number) => {
      let c = 0;
      let q = 1;
      for (let i = 0; i < m; i++) {
        q = 2 * off + V[i]! - lambda - (i > 0 ? (off * off) / q : 0);
        if (q === 0) q = 1e-300;
        if (q < 0) c++;
      }
      return c;
    };
    for (const A of [1, 4, 6, 10, 12]) {
      const V = new Float64Array(m);
      for (let i = 0; i < m; i++) {
        const c = 1 / Math.cosh(-30 + (i + 1) * h);
        V[i] = -A * c * c;
      }
      // 束縛状態（負の固有値）のうち −0.01 より下のもの。κ = 0.1 未満の浅いものは区間の端に届くので数えない
      const nBound = countBelow(V, -0.01);
      const ks = kappas(A);
      expect(nBound, `A = ${A}`).toBe(ks.length);
      const found: number[] = [];
      for (let j = 0; j < nBound; j++) {
        // 小さいほうから j + 1 番目の固有値
        let lo = -A - 1;
        let hi = -0.01;
        for (let it = 0; it < 60; it++) {
          const mid = (lo + hi) / 2;
          if (countBelow(V, mid) > j) hi = mid;
          else lo = mid;
        }
        found.push(Math.sqrt(-(lo + hi) / 2));
      }
      console.info(`kdv-inverse-scattering A = ${A}: 差分法の κ ${found.map((k) => k.toFixed(5)).join(", ")}（式 ${ks.map((k) => k.toFixed(5)).join(", ")}）`);
      found.forEach((k, i) => expect(Math.abs(k - ks[i]!), `A = ${A}`).toBeLessThan(1e-3));
    }
  });

  for (const A of [2, 6]) {
    it(`[厳密解] A = ${A}: t = 3 の数値解が反射のない ${A === 2 ? 1 : 2} ソリトン解と一致する`, () => {
      const err = errorAt(run(A));
      console.info(`kdv-inverse-scattering A = ${A}: t = 3 の相対 L² 誤差 = ${err.toExponential(3)}`);
      expect(err).toBeLessThan(1e-5);
    });
  }

  it("[厳密解] A = 6 の厳密解は t = 0 で 6 sech²(x − X0) と丸め誤差の範囲で一致する", () => {
    const setup = sim.setup({ A: 6 }) as KdvSetup;
    let m = 0;
    for (const x of gridPoints(setup.grid)) m = Math.max(m, Math.abs(setup.exact!(x, 0) - setup.initial(x)));
    console.info(`kdv-inverse-scattering A = 6: t = 0 の厳密解と初期値の差 ${m.toExponential(2)}`);
    expect(m).toBeLessThan(1e-12);
  });

  it(
    "[収束] A = 6, 12: 時間刻みを Δt → Δt/2 → Δt/4 と半分にしていくと、解の差がおよそ 1/16 ずつ縮む（時間方向に 4 次精度）",
    () => {
      // 厳密解との誤差は格子（エイリアス除去で残す波数）による誤差が大きいので、時間刻みだけを変えた解どうしの差で次数を見る
      for (const A of [6, 12]) {
        const [a, b, c] = [1, 0.5, 0.25].map((f) => run(A, { tEnd: 1.2, dtFactor: f }));
        const z = new Float64Array(a!.u.length);
        const d1 = relativeL2Error(a!.setup.grid, { re: a!.u, im: z }, { re: b!.u, im: z });
        const d2 = relativeL2Error(a!.setup.grid, { re: b!.u, im: z }, { re: c!.u, im: z });
        console.info(`kdv-inverse-scattering A = ${A}: t = 1.2 の差 |u(Δt) − u(Δt/2)| = ${d1.toExponential(3)}, |u(Δt/2) − u(Δt/4)| = ${d2.toExponential(3)}, 比 ${(d1 / d2).toFixed(2)}`);
        expect(d1).toBeLessThan(5e-3);
        expect(d1 / d2).toBeGreaterThan(12);
        expect(d1 / d2).toBeLessThan(32);
      }
    },
    LONG,
  );

  it("[厳密解] A = 12: t = 3 の山は 3 つで、高さが予言 18, 8, 2 と相対 1e-3 以内", () => {
    const r = run(12);
    const p = peaks(r, r.u, thresholdFor(12));
    console.info(`kdv-inverse-scattering A = 12: 山 ${p.map((q) => `${q.height.toFixed(5)} @ ${q.x.toFixed(3)}`).join(", ")}`);
    expect(p.length).toBe(3);
    [18, 8, 2].forEach((h, i) => expect(Math.abs(p[i]!.height - h) / h).toBeLessThan(1e-3));
  });

  it("[厳密解] A = 10（放射あり）: t = 3 の山は 3 つで、上の 2 つの高さが予言と相対 1e-3 以内", () => {
    const r = run(10);
    const pred = countable(10);
    const p = peaks(r, r.u, thresholdFor(10));
    console.info(
      `kdv-inverse-scattering A = 10: 山 ${p.map((q) => `${q.height.toFixed(5)} @ ${q.x.toFixed(3)}`).join(", ")}（予言 ${pred.map((h) => h.toFixed(5)).join(", ")}）`,
    );
    expect(p.length).toBe(3);
    for (let i = 0; i < 2; i++) expect(Math.abs(p[i]!.height - pred[i]!) / pred[i]!).toBeLessThan(1e-3);
    // 3 つめ（κ ≈ 0.70）はまだ放射と重なっていて、予言との差は 1% 未満
    expect(Math.abs(p[2]!.height - pred[2]!) / pred[2]!).toBeLessThan(1e-2);
  });

  it("[厳密解] A = 4（放射あり）: t = 3 の山は 2 つで、大きいほうの高さが予言 4.8769 と相対 1e-3 以内", () => {
    const r = run(4);
    const pred = countable(4);
    const p = peaks(r, r.u, thresholdFor(4));
    console.info(
      `kdv-inverse-scattering A = 4: 山 ${p.map((q) => `${q.height.toFixed(5)} @ ${q.x.toFixed(3)}`).join(", ")}（予言 ${pred.map((h) => h.toFixed(5)).join(", ")}）`,
    );
    expect(p.length).toBe(2);
    expect(Math.abs(p[0]!.height - pred[0]!) / pred[0]!).toBeLessThan(1e-3);
    // 2 つめ（κ ≈ 0.56、高さ 0.63）は t = 3 ではまだ放射と分かれきっていない（3% 未満）
    expect(Math.abs(p[1]!.height - pred[1]!) / pred[1]!).toBeLessThan(3e-2);
  });

  for (const A of [1, 4, 10, 12]) {
    it(
      `[収束] A = ${A}: t = 3 の山の数が ⌈s⌉ = ${Math.ceil(sOf(A))}、格子点を半分にしても、時間刻みを半分にしても変わらない`,
      () => {
        const th = thresholdFor(A);
        const expected = countable(A).length;
        expect(expected).toBe(Math.ceil(sOf(A)));
        const base = peaks(run(A), run(A).u, th);
        const variants: { n?: number; dtFactor?: number }[] = [{}, { n: 1024 }];
        if (A >= 10) variants.push({ dtFactor: 0.5 });
        for (const opts of variants) {
          const r = run(A, opts);
          const p = peaks(r, r.u, th);
          const dTop = Math.abs(p[0]!.height - base[0]!.height) / base[0]!.height;
          console.info(
            `kdv-inverse-scattering A = ${A} ${JSON.stringify(opts)}: 山 ${p.length} 個 ${p.map((q) => q.height.toFixed(5)).join(", ")}（いちばん高い山の差 ${dTop.toExponential(2)}）`,
          );
          expect(p.length, JSON.stringify(opts)).toBe(expected);
          // 格子点を半分にすると高い山は数 % 低く出るが、個数は変わらない
          expect(dTop, JSON.stringify(opts)).toBeLessThan(opts.n ? 0.1 : 5e-4);
        }
      },
      LONG,
    );
  }

  it(
    "[収束] A = 12: 格子点を倍（N = 4096）にしても、3 つの山の高さの差は相対 5e-4 未満（ページの格子で解像できている）",
    () => {
      const base = run(12);
      const fine = run(12, { n: 4096 });
      const p = peaks(base, base.u, thresholdFor(12));
      const q = peaks(fine, fine.u, thresholdFor(12));
      const d = p.map((a, i) => Math.abs(a.height - q[i]!.height) / q[i]!.height);
      console.info(`kdv-inverse-scattering A = 12: N = 4096 の山 ${q.map((a) => a.height.toFixed(5)).join(", ")}、N = 2048 との差 ${d.map((v) => v.toExponential(2)).join(", ")}`);
      expect(q.length).toBe(3);
      for (const v of d) expect(v).toBeLessThan(5e-4);
    },
    LONG,
  );

  it("[保存量] t = 0 の ∫u, ∫u², H が理論値 2A, 4A²/3, 8A²/15 − 16A³/15 と一致する", () => {
    for (const A of [0.5, 1, 2, 4, 6, 10, 12]) {
      const setup = sim.setup({ A }) as KdvSetup;
      const u0 = createSolver(setup).values();
      const d1 = Math.abs(kdvIntegral(setup.grid, u0) - 2 * A);
      const d2 = Math.abs(kdvL2(setup.grid, u0) - (4 / 3) * A * A);
      const d3 = Math.abs(kdvEnergy(setup.grid, u0) - ((8 / 15) * A * A - (16 / 15) * A ** 3));
      console.info(`kdv-inverse-scattering A = ${A}: 理論値との差 ∫u ${d1.toExponential(2)}, ∫u² ${d2.toExponential(2)}, H ${d3.toExponential(2)}`);
      expect(d1).toBeLessThan(1e-10);
      expect(d2).toBeLessThan(1e-10);
      expect(d3).toBeLessThan(1e-9);
    }
  });

  it("[保存量] t = 3 までの変化: ∫u は丸め誤差の範囲、∫u² と H の相対変化は 1e-3 未満", () => {
    for (const A of [1, 2, 4, 6, 10, 12]) {
      const { setup, u0, u } = run(A);
      const d1 = Math.abs(kdvIntegral(setup.grid, u) - kdvIntegral(setup.grid, u0));
      const d2 = relativeDrift(kdvL2(setup.grid, u), kdvL2(setup.grid, u0));
      const d3 = relativeDrift(kdvEnergy(setup.grid, u), kdvEnergy(setup.grid, u0));
      console.info(`kdv-inverse-scattering A = ${A}: 変化 ∫u ${d1.toExponential(2)}, ∫u² ${d2.toExponential(2)}（相対）, H ${d3.toExponential(2)}（相対）`);
      expect(d1).toBeLessThan(1e-12);
      expect(d2).toBeLessThan(1e-3);
      expect(d3).toBeLessThan(1e-3);
    }
  });

  it("[保存量] 数値解の山の高さから測ったソリトンの取り分 Σ (16/3)κ³ は ∫u² 以下で、s が整数なら ∫u² と相対 3e-4 以内で一致する", () => {
    for (const A of [1, 2, 4, 6, 10, 12]) {
      const r = run(A);
      const total = kdvL2(r.setup.grid, r.u);
      const predicted = kappas(A).reduce((s, k) => s + (16 / 3) * k ** 3, 0);
      const p = peaks(r, r.u, thresholdFor(A));
      // 測った高さ h = 2κ² から κ = √(h/2)
      const measured = p.reduce((s, q) => s + (16 / 3) * Math.sqrt(q.height / 2) ** 3, 0);
      console.info(
        `kdv-inverse-scattering A = ${A}: ∫u² = ${total.toFixed(5)}（理論 ${((4 / 3) * A * A).toFixed(5)}）, 予言の取り分 ${predicted.toFixed(5)}（残り ${((4 / 3) * A * A - predicted).toExponential(3)}）, 測った山 ${p.length} 個の取り分 ${measured.toFixed(5)}（残り ${(total - measured).toExponential(3)}）`,
      );
      expect(measured).toBeLessThan(total);
      if (isReflectionless(A)) expect((total - measured) / total).toBeLessThan(3e-4);
    }
  });

  it("[保存量] s が整数（A = 2, 6, 12）なら放射が出ない: t = 3 の u の最小値が −1e-3 より大きい。A = 1, 4, 10 では −1e-2 より深い負の谷ができる", () => {
    // 2 ソリトン・3 ソリトン解は正なので、整数の s で残る負の値は数値誤差（A = 12 では、いちばん高い山の前に
    // エイリアス除去で残す波数の打ち切りによる −4e-4 ほどの揺れ。格子点を倍にすると −3e-5 ほどに縮む）
    for (const A of [1, 2, 4, 6, 10, 12]) {
      const m = minimum(run(A).u);
      console.info(`kdv-inverse-scattering A = ${A}: t = 3 の min u = ${m.toExponential(3)}`);
      if (isReflectionless(A)) expect(m).toBeGreaterThan(-1e-3);
      else expect(m).toBeLessThan(-1e-2);
    }
  });
});

/** プリセットのパラメータでの t = 3 の解 */
function presetRun(label: string) {
  const p = presets.find((q) => q.label === label)!.params;
  return run({ ...defaultParams(sim), ...p }.A!);
}

describe("やってみる", () => {
  it("[やってみる] 低い山 A = 1: ソリトンは 1 つ（予言の高さ 0.76）、放射で u の最小値は −0.1 ほど", () => {
    const r = presetRun("低い山 A = 1");
    expect(r.A).toBe(1);
    expect(sOf(1)).toBeCloseTo(0.618, 3);
    expect(2 * kappas(1)[0]! ** 2).toBeCloseTo(0.76, 2);
    const p = peaks(r, r.u, thresholdFor(1));
    const m = minimum(r.u);
    console.info(`kdv-inverse-scattering 低い山 A = 1: 山 ${p.map((q) => q.height.toFixed(4)).join(", ")}, min u = ${m.toFixed(4)}`);
    expect(p.length).toBe(1);
    expect(m).toBeLessThan(-0.08);
    expect(m).toBeGreaterThan(-0.12);
  });

  it("[やってみる] 放射なし A = 6: 高さ 8 と 2 の 2 つだけ（放射なし、厳密解と一致）", () => {
    const r = presetRun("放射なし A = 6");
    expect(r.A).toBe(6);
    const p = peaks(r, r.u, thresholdFor(6));
    console.info(`kdv-inverse-scattering 放射なし A = 6: 山 ${p.map((q) => q.height.toFixed(5)).join(", ")}, min u = ${minimum(r.u).toExponential(2)}`);
    expect(p.length).toBe(2);
    [8, 2].forEach((h, i) => expect(Math.abs(p[i]!.height - h) / h).toBeLessThan(1e-3));
    expect(minimum(r.u)).toBeGreaterThan(-1e-4);
    expect(errorAt(r)).toBeLessThan(1e-5);
  });

  it("[やってみる] 放射なし A = 12: 高さ 18・8・2 の 3 つだけ（放射なし）", () => {
    const r = presetRun("放射なし A = 12");
    expect(r.A).toBe(12);
    const p = peaks(r, r.u, thresholdFor(12));
    expect(p.length).toBe(3);
    [18, 8, 2].forEach((h, i) => expect(Math.abs(p[i]!.height - h) / h).toBeLessThan(1e-3));
    console.info(`kdv-inverse-scattering 放射なし A = 12: 山 ${p.map((q) => q.height.toFixed(5)).join(", ")}, min u = ${minimum(r.u).toExponential(2)}`);
    expect(minimum(r.u)).toBeGreaterThan(-1e-3);
  });
});
