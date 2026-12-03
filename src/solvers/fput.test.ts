import { describe, expect, it } from "vitest";
import { FputSolver } from "./fput";

/** x_j = A sin(kπj/N)、p_j = 0 から始めた solver */
function lattice(N: number, alpha: number, dt: number, A: number, k = 1): FputSolver {
  const s = new FputSolver(N, alpha, dt);
  const x = new Float64Array(N + 1);
  for (let j = 0; j <= N; j++) x[j] = A * Math.sin((k * Math.PI * j) / N);
  s.setState(x, new Float64Array(N + 1));
  return s;
}

/** α = 0 の厳密解 x_j(t) = A sin(kπj/N) cos(ω_k t) との最大誤差 */
function linearError(N: number, dt: number, tEnd: number, k: number): number {
  const s = lattice(N, 0, dt, 1, k);
  s.step(Math.round(tEnd / dt));
  const w = 2 * Math.sin((k * Math.PI) / (2 * N));
  let m = 0;
  for (let j = 0; j <= N; j++) m = Math.max(m, Math.abs(s.x[j]! - Math.sin((k * Math.PI * j) / N) * Math.cos(w * s.t)));
  return m;
}

describe("FPUT 格子の solver（velocity Verlet）", () => {
  it("[厳密解] α = 0 の基準モードの振動と一致し、Δt を半分にすると誤差が 1/4 になる（2 次）", () => {
    for (const k of [1, 3]) {
      const e1 = linearError(16, 0.1, 200, k);
      const e2 = linearError(16, 0.05, 200, k);
      console.info(`k = ${k}: 誤差 ${e1.toExponential(2)} → ${e2.toExponential(2)}（比 ${(e1 / e2).toFixed(2)}）`);
      expect(e2).toBeLessThan(1e-3);
      expect(e1 / e2).toBeGreaterThan(3.5);
      expect(e1 / e2).toBeLessThan(4.5);
    }
  });

  it("[保存量] α = 0 ではモードのエネルギーの和が H と丸め誤差で一致し、各モードのエネルギーがほぼ変わらない", () => {
    const s = new FputSolver(16, 0, 0.05);
    const x = new Float64Array(17);
    const p = new Float64Array(17);
    for (let j = 1; j < 16; j++) {
      x[j] = Math.sin(0.7 * j) + 0.3 * Math.cos(1.9 * j);
      p[j] = 0.2 * Math.sin(2.3 * j);
    }
    s.setState(x, p);
    const e0 = s.modeEnergies();
    const sum = (e: Float64Array) => e.reduce((a, b) => a + b, 0);
    expect(Math.abs(sum(e0) / s.energy() - 1)).toBeLessThan(1e-13);
    s.step(4000);
    const e1 = s.modeEnergies();
    // α = 0 では velocity Verlet が各モードを別々に進める（モードの間でエネルギーが移らない）。
    // E_k は連続時間の式なので離散化の分だけ揺れるが、そのずれは O(Δt²) にとどまる
    for (let k = 1; k < 16; k++) expect(Math.abs(e1[k]! - e0[k]!)).toBeLessThan(5e-3 * Math.max(...e0));
  });

  it("[保存量] α ≠ 0 でも H のずれは O(Δt²) で、増え続けない", () => {
    const drift = (dt: number) => {
      const s = lattice(32, 0.25, dt, 1);
      const h0 = s.energy();
      let m = 0;
      const per = Math.round(1 / dt);
      for (let n = 0; n < 2000; n++) {
        s.step(per);
        m = Math.max(m, Math.abs(s.energy() / h0 - 1));
      }
      return m;
    };
    const d1 = drift(0.1);
    const d2 = drift(0.05);
    console.info(`H の最大の相対的なずれ（t ≤ 2000）: Δt = 0.1 で ${d1.toExponential(2)}、0.05 で ${d2.toExponential(2)}（比 ${(d1 / d2).toFixed(2)}）`);
    expect(d2).toBeLessThan(1e-4);
    expect(d1 / d2).toBeGreaterThan(3.5);
    expect(d1 / d2).toBeLessThan(4.5);
  });
});
