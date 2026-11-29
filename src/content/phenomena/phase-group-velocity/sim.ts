import { linearGaussian, periodize, type GaussianPacket } from "../../../lib/exact";
import { defineSim, type Marker } from "../../../lib/simulation";
import { makeGrid } from "../../../solvers/grid";

/**
 * 位相速度と群速度（線形 Schrödinger 方程式 i u_t + u_xx = 0、ω = k²、周期 L = 80）。
 *
 * 初期値は Gauss 波束 e^{−(x−x₀)²/(2s²)} e^{ik₀(x−x₀)}。計算は src/solvers/linear.ts（ω(k) = k² の Fourier 乗数）。
 * 2 つの印を同時に動かす:
 *   - 山の印: x₀ + (ω/k) t = x₀ + k₀ t（位相速度。t = 0 の包絡線の頂点にある山から出発する）
 *   - 包絡線の印: x₀ + (dω/dk) t = x₀ + 2k₀ t（群速度。厳密解の |u| の頂点そのもの）
 */
export const LENGTH = 80;
export const CENTER = -24;

export function packet(width: number, wavenumber: number): GaussianPacket {
  return { amplitude: 1, width, center: CENTER, wavenumber };
}

/** 位相速度 ω/k = k（ω = k²） */
export const phaseVelocity = (k: number) => k;
/** 群速度 dω/dk = 2k */
export const groupVelocity = (k: number) => 2 * k;

/** 周期区間 [−L/2, L/2) に戻す */
export function wrap(x: number): number {
  return x - LENGTH * Math.floor((x + LENGTH / 2) / LENGTH);
}

/** 表示用（負号は U+2212） */
function fmt(v: number): string {
  return (Math.round(v * 100) / 100).toString().replace("-", "−");
}

export default defineSim({
  params: [
    {
      key: "k0",
      label: "波数 k₀",
      min: 0.5,
      max: 3,
      step: 0.5,
      default: 2,
      description: "山は ω/k = k₀、包絡線は dω/dk = 2k₀ で進む",
    },
    {
      key: "s",
      label: "包絡線の幅 s",
      min: 4,
      max: 8,
      step: 0.5,
      default: 6,
      description: "細いほど包絡線が速く広がる",
    },
  ],
  setup(p) {
    const k0 = p.k0 ?? 2;
    const pk = packet(p.s ?? 6, k0);
    const exact = (x: number, t: number) => periodize((y, tt) => linearGaussian(pk, 1, y, tt), LENGTH, x, t);
    const markers = (t: number): Marker[] => [
      { x: wrap(CENTER + groupVelocity(k0) * t), label: `包絡線（dω/dk = ${fmt(groupVelocity(k0))}）` },
      { x: wrap(CENTER + phaseVelocity(k0) * t), label: `山（ω/k = ${fmt(phaseVelocity(k0))}）` },
    ];
    return {
      kind: "linear",
      grid: makeGrid(1024, LENGTH),
      omega: (k) => k * k,
      dt: 0.01,
      stepsPerFrame: 2,
      tEnd: 6,
      initial: (x) => exact(x, 0),
      exact,
      markers,
      yRange: [-1.15, 1.15],
      showRe: true,
    };
  },
});
