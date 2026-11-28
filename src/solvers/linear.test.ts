import { describe, expect, it } from "vitest";
import { mass, relativeDrift } from "../lib/conserved";
import { l2Distance, l2Norm, relativeL2Error } from "../lib/norms";
import { FFT, wavenumbers } from "./fft";
import { makeGrid, sampleField, type ComplexField, type Grid1D } from "./grid";
import { LinearDispersive } from "./linear";
import { SchrodingerSplitStep } from "./schrodinger";

/** 分散関係と、その平面波が解になる方程式 */
const RELATIONS: { name: string; omega: (k: number) => number }[] = [
  { name: "線形 Schrödinger i u_t + u_xx = 0（ω = k²）", omega: (k) => k * k },
  { name: "Airy u_t + u_xxx = 0（ω = −k³）", omega: (k) => -(k ** 3) },
  { name: "Klein–Gordon の正の枝（ω = √(1 + k²)）", omega: (k) => Math.sqrt(1 + k * k) },
  { name: "移流 u_t + u_x = 0（ω = k）", omega: (k) => k },
];

/** Fourier 空間で (ik)^p を掛けた ∂_x^p u */
function derivative(grid: Grid1D, u: ComplexField, p: number, fft = new FFT(grid.n)): ComplexField {
  const re = u.re.slice();
  const im = u.im.slice();
  fft.forward(re, im);
  const k = wavenumbers(grid.n, grid.length);
  for (let j = 0; j < grid.n; j++) {
    // (ik)^p = k^p · i^p
    const kp = k[j]! ** p;
    const [cr, ci] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ][p % 4]!;
    const a = re[j]! * kp;
    const b = im[j]! * kp;
    re[j] = a * cr! - b * ci!;
    im[j] = a * ci! + b * cr!;
  }
  fft.inverse(re, im);
  return { re, im };
}

function at(grid: Grid1D, omega: (k: number) => number, u0: ComplexField, t: number): ComplexField {
  const s = new LinearDispersive(grid, omega, t);
  s.setState(u0);
  s.step(1);
  return s.snapshot();
}

const grid = makeGrid(256, 4 * Math.PI);
const bump = (x: number): [number, number] => [Math.exp(-2 * x * x) * Math.cos(x), Math.exp(-2 * x * x) * Math.sin(2 * x)];

describe("分散関係 ω(k) の Fourier 乗数による線形の propagator", () => {
  for (const { name, omega } of RELATIONS) {
    it(`[厳密解] ${name}: 平面波 e^{ikx} が e^{i(kx − ω(k)t)} になる（周期区間の波数 k = m/2 のすべて）`, () => {
      let worst = 0;
      for (let m = -6; m <= 6; m++) {
        const k = m / 2;
        const w = omega(k);
        const u0 = sampleField(grid, (x) => [Math.cos(k * x), Math.sin(k * x)]);
        const t = 3.7;
        const u = at(grid, omega, u0, t);
        const exact = sampleField(grid, (x) => [Math.cos(k * x - w * t), Math.sin(k * x - w * t)]);
        worst = Math.max(worst, relativeL2Error(grid, u, exact));
      }
      expect(worst).toBeLessThan(1e-12);
    });

    it(`[保存量] ${name}: 質量 ∫|u|² が丸め誤差の範囲で保存される`, () => {
      const u0 = sampleField(grid, bump);
      const s = new LinearDispersive(grid, omega, 0.01);
      s.setState(u0);
      s.step(500);
      expect(relativeDrift(mass(grid, s.snapshot()), mass(grid, u0))).toBeLessThan(1e-13);
    });
  }

  it("step(n) を 1 回呼ぶのと step(1) を n 回呼ぶのは同じ結果になり、時刻も n·dt になる", () => {
    const u0 = sampleField(grid, bump);
    const a = new LinearDispersive(grid, (k) => -(k ** 3), 0.01);
    const b = new LinearDispersive(grid, (k) => -(k ** 3), 0.01);
    a.setState(u0);
    b.setState(u0);
    a.step(70);
    for (let i = 0; i < 70; i++) b.step(1);
    expect(l2Distance(grid, a.snapshot(), b.snapshot())).toBe(0);
    expect(a.t).toBe(b.t);
    expect(a.t).toBe(70 * 0.01);
  });

  it("ω = αk² では、既存の split-step（κ = 0）と丸め誤差の範囲で一致する", () => {
    const g = makeGrid(512, 40);
    const u0 = sampleField(g, bump);
    const a = new LinearDispersive(g, (k) => 0.5 * k * k, 0.01);
    const b = new SchrodingerSplitStep(g, { alpha: 0.5, kappa: 0 }, 0.01);
    a.setState(u0);
    b.setState(u0);
    a.step(300);
    b.step(300);
    expect(relativeL2Error(g, a.snapshot(), b.snapshot())).toBeLessThan(1e-12);
  });

  /*
   * 符号の取り違え（ω と −ω、e^{i(kx−ωt)} と e^{i(kx+ωt)}）は、上の平面波のテストでは
   * 期待値の側も同じ式から作るので見逃しうる。そこで、計算した解を方程式そのものに代入し、
   * 時間微分を中心差分で近似した残差が、差分の刻み h を半分にするたび 1/4 になる（= 残差は差分の誤差だけ）ことを確かめる。
   */
  describe("[収束] 計算した解を方程式に代入すると、残差が時間の差分の誤差 O(h²) だけになる", () => {
    const t = 0.8;
    // 波数 |k| ≤ 3 の三角多項式（周期区間でなめらかで、高い波数の成分を含まない）
    const u0 = sampleField(grid, (x) => {
      let re = 0;
      let im = 0;
      for (let m = -6; m <= 6; m++) {
        const c = 1 / (1 + m * m);
        const ph = (m * x) / 2 + 0.3 * m;
        re += c * Math.cos(ph);
        im += c * Math.sin(ph);
      }
      return [re, im];
    });
    const fft = new FFT(grid.n);
    const residualOrders = (residual: (h: number) => number) => {
      const r = [0.004, 0.002, 0.001].map(residual);
      return { r, orders: r.slice(1).map((e, i) => Math.log2(r[i]! / e)) };
    };

    it("線形 Schrödinger i u_t + u_xx = 0", () => {
      const omega = (k: number) => k * k;
      const { r, orders } = residualOrders((h) => {
        const up = at(grid, omega, u0, t + h);
        const um = at(grid, omega, u0, t - h);
        const uxx = derivative(grid, at(grid, omega, u0, t), 2, fft);
        // i u_t + u_xx: u_t ≈ (u(t+h) − u(t−h)) / 2h、i(a + ib) = −b + ia
        const res: ComplexField = { re: new Float64Array(grid.n), im: new Float64Array(grid.n) };
        for (let j = 0; j < grid.n; j++) {
          const utRe = (up.re[j]! - um.re[j]!) / (2 * h);
          const utIm = (up.im[j]! - um.im[j]!) / (2 * h);
          res.re[j] = -utIm + uxx.re[j]!;
          res.im[j] = utRe + uxx.im[j]!;
        }
        return l2Norm(grid, res);
      });
      for (const o of orders) expect(o).toBeCloseTo(2, 1);
      expect(r[2]).toBeLessThan(1e-3);
    });

    it("Airy u_t + u_xxx = 0（ω = −k³。符号を逆にすると残差は縮まない）", () => {
      for (const sign of [1, -1]) {
        const omega = (k: number) => -sign * k ** 3;
        const { r, orders } = residualOrders((h) => {
          const up = at(grid, omega, u0, t + h);
          const um = at(grid, omega, u0, t - h);
          const uxxx = derivative(grid, at(grid, omega, u0, t), 3, fft);
          const res: ComplexField = { re: new Float64Array(grid.n), im: new Float64Array(grid.n) };
          for (let j = 0; j < grid.n; j++) {
            res.re[j] = (up.re[j]! - um.re[j]!) / (2 * h) + uxxx.re[j]!;
            res.im[j] = (up.im[j]! - um.im[j]!) / (2 * h) + uxxx.im[j]!;
          }
          return l2Norm(grid, res) / l2Norm(grid, uxxx);
        });
        if (sign === 1) {
          for (const o of orders) expect(o).toBeCloseTo(2, 1);
          expect(r[2]).toBeLessThan(1e-3);
        } else {
          expect(r[2]).toBeGreaterThan(1);
        }
      }
    });

    it("Klein–Gordon u_tt − u_xx + u = 0（ω = √(1 + k²) の解の実部）", () => {
      const omega = (k: number) => Math.sqrt(1 + k * k);
      const { r, orders } = residualOrders((h) => {
        const up = at(grid, omega, u0, t + h);
        const u = at(grid, omega, u0, t);
        const um = at(grid, omega, u0, t - h);
        const uxx = derivative(grid, { re: u.re, im: new Float64Array(grid.n) }, 2, fft);
        const res: ComplexField = { re: new Float64Array(grid.n), im: new Float64Array(grid.n) };
        for (let j = 0; j < grid.n; j++) {
          const utt = (up.re[j]! - 2 * u.re[j]! + um.re[j]!) / (h * h);
          res.re[j] = utt - uxx.re[j]! + u.re[j]!;
        }
        return l2Norm(grid, res) / l2Norm(grid, { re: u.re, im: new Float64Array(grid.n) });
      });
      for (const o of orders) expect(o).toBeCloseTo(2, 1);
      expect(r[2]).toBeLessThan(1e-3);
    });

    it("移流 u_t + u_x = 0（ω = k）", () => {
      const omega = (k: number) => k;
      const { r, orders } = residualOrders((h) => {
        const up = at(grid, omega, u0, t + h);
        const um = at(grid, omega, u0, t - h);
        const ux = derivative(grid, at(grid, omega, u0, t), 1, fft);
        const res: ComplexField = { re: new Float64Array(grid.n), im: new Float64Array(grid.n) };
        for (let j = 0; j < grid.n; j++) {
          res.re[j] = (up.re[j]! - um.re[j]!) / (2 * h) + ux.re[j]!;
          res.im[j] = (up.im[j]! - um.im[j]!) / (2 * h) + ux.im[j]!;
        }
        return l2Norm(grid, res) / l2Norm(grid, ux);
      });
      for (const o of orders) expect(o).toBeCloseTo(2, 1);
      expect(r[2]).toBeLessThan(1e-3);
    });
  });
});
