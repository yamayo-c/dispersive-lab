import { useEffect, useId, useRef, useState } from "react";
import { A_DEFAULT, A_MAX, A_MIN, SLOPE_WINDOW, T_END } from "../hero/sim";
import type { HeroRequest, HeroResponse } from "./hero.worker";

/**
 * トップのヒーロー「広がる／まとまる」（案）。
 * focusing 立方 NLS に Gauss 型の初期値 A e^{−x²/2} を置き、振幅 A だけを動かせる時空図と、max|u| の log-log の曲線。
 * 計算は Web Worker（hero.worker.ts → src/hero/run.ts）。ここは描くだけ。
 *
 * 動き: 最初の 1 回だけ、時空図が t の向き（下から上）に描き進む。振幅を変えたあとは短く描き進む。
 * prefers-reduced-motion では動かさず、計算が届いたら全体を出す。
 */

/** 画面の幅ごとの内部の解像度と横軸の範囲。広い画面では題名が左に、つまみが右下に重なるので、x = 0 をその間（左から 6 割弱）に置く */
const LAYOUTS = {
  wide: { width: 960, height: 480, xRange: [-46, 34] as const },
  tall: { width: 480, height: 600, xRange: [-14, 14] as const },
};
const NARROW = "(max-width: 47.99rem)";
const FIRST_REVEAL_MS = 2600;
const REVEAL_MS = 900;

/** log-log の図の範囲 */
const CHART = { t0: 0.5, t1: T_END, y0: 0.02, y1: 4 };
const CHART_W = 248;
const CHART_H = 132;
const PAD = { left: 30, right: 8, top: 8, bottom: 20 };

type Layout = keyof typeof LAYOUTS;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function formatA(a: number): string {
  return a.toFixed(1);
}

export default function HeroSpread() {
  const [A, setA] = useState(A_DEFAULT);
  const [layout, setLayout] = useState<Layout>("wide");
  const [result, setResult] = useState<HeroResponse>();
  /** 描き進んだ割合（0〜1） */
  const [reveal, setReveal] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const idRef = useRef(0);
  const firstRef = useRef(true);
  const sliderId = useId();

  // 画面の幅で横長と縦長を切り替える
  useEffect(() => {
    const mq = window.matchMedia(NARROW);
    const apply = () => setLayout(mq.matches ? "tall" : "wide");
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  // Worker
  useEffect(() => {
    const worker = new Worker(new URL("./hero.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    worker.onmessage = (ev: MessageEvent<HeroResponse>) => {
      if (ev.data.id !== idRef.current) return;
      const off = offRef.current ?? document.createElement("canvas");
      offRef.current = off;
      off.width = ev.data.width;
      off.height = ev.data.height;
      off.getContext("2d")!.putImageData(new ImageData(ev.data.rgba, ev.data.width, ev.data.height), 0, 0);
      setResult(ev.data);
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  // 振幅か画面の向きが変わったら計算を頼む（スライダーを動かしている間は少し待つ）
  useEffect(() => {
    const t = window.setTimeout(() => {
      const L = LAYOUTS[layout];
      idRef.current += 1;
      const req: HeroRequest = { id: idRef.current, A, width: L.width, height: L.height, xRange: L.xRange };
      workerRef.current?.postMessage(req);
    }, firstRef.current ? 0 : 140);
    return () => window.clearTimeout(t);
  }, [A, layout]);

  // 結果が届いたら描き進める。自動で長く動くのは最初の 1 回だけ
  useEffect(() => {
    if (!result) return;
    if (prefersReducedMotion()) {
      setReveal(1);
      firstRef.current = false;
      return;
    }
    const duration = firstRef.current ? FIRST_REVEAL_MS : REVEAL_MS;
    firstRef.current = false;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const f = Math.min(1, (now - start) / duration);
      // 速く出て、ゆっくり止まる（トップの今の図と同じ曲線に近い）
      setReveal(1 - Math.pow(1 - f, 3));
      if (f < 1) raf = requestAnimationFrame(tick);
    };
    setReveal(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result]);

  // 時空図を描く（描き進んだ下の部分だけ）
  useEffect(() => {
    const canvas = canvasRef.current;
    const off = offRef.current;
    if (!canvas || !off || !result) return;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, w, h);
      const rows = Math.round(result.height * reveal);
      if (rows <= 0) return;
      const sy = result.height - rows;
      const dy = Math.round(h * (sy / result.height));
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(off, 0, sy, result.width, rows, 0, dy, w, h - dy);
      if (reveal < 1) {
        // 時刻 t の線
        ctx.fillStyle = getComputedStyle(canvas).getPropertyValue("--stage-ink").trim() || "#dce4ea";
        ctx.globalAlpha = 0.9;
        ctx.fillRect(0, dy, w, Math.max(1, Math.round(dpr)));
        ctx.globalAlpha = 1;
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [result, reveal]);

  // log-log の曲線（描き進んだ時刻まで）
  const lx = (t: number) => PAD.left + ((Math.log(t) - Math.log(CHART.t0)) / (Math.log(CHART.t1) - Math.log(CHART.t0))) * (CHART_W - PAD.left - PAD.right);
  const ly = (y: number) =>
    PAD.top + (1 - (Math.log(Math.min(CHART.y1, Math.max(CHART.y0, y))) - Math.log(CHART.y0)) / (Math.log(CHART.y1) - Math.log(CHART.y0))) * (CHART_H - PAD.top - PAD.bottom);
  let curve = "";
  let ref = "";
  let shownT = 0;
  if (result) {
    shownT = result.t[result.t.length - 1]! * reveal;
    const pts: string[] = [];
    for (let i = 0; i < result.t.length; i++) {
      const t = result.t[i]!;
      if (t < CHART.t0 || t > shownT + 1e-9) continue;
      pts.push(`${lx(t).toFixed(1)},${ly(result.supNorm[i]!).toFixed(1)}`);
    }
    curve = pts.length > 1 ? `M${pts.join("L")}` : "";
    // 傾き −1/2 の参照線: 窓の始め t = SLOPE_WINDOW[0] で曲線と同じ値から
    const [w0, w1] = SLOPE_WINDOW;
    let i0 = 0;
    for (let i = 1; i < result.t.length; i++) if (Math.abs(result.t[i]! - w0) < Math.abs(result.t[i0]! - w0)) i0 = i;
    const s0 = result.supNorm[i0]!;
    ref = `M${lx(w0).toFixed(1)},${ly(s0).toFixed(1)}L${lx(w1).toFixed(1)},${ly(s0 * Math.sqrt(w0 / w1)).toFixed(1)}`;
  }

  return (
    <>
      <canvas
        ref={canvasRef}
        className="hs-canvas"
        role="img"
        aria-label={`集束型の立方非線形 Schrödinger 方程式に、高さ ${formatA(A)} の Gauss 型の初期値を置いた時空図。横軸が位置 x、縦軸が時刻 t（下の 0 から上の ${T_END}）、明るさが |u|。`}
      />
      <div className="hs-panel">
        <div className="hs-control">
          <label htmlFor={sliderId}>
            振幅 <i className="mi">A</i>
            <span className="hs-value">{formatA(A)}</span>
          </label>
          <input
            id={sliderId}
            type="range"
            min={A_MIN}
            max={A_MAX}
            step={0.1}
            value={A}
            onChange={(e) => setA(Number(e.currentTarget.value))}
            aria-valuetext={`A = ${formatA(A)}`}
          />
          <div className="hs-ends" aria-hidden="true">
            <span>広がる</span>
            <span>まとまる</span>
          </div>
        </div>
        <figure className="hs-chart">
          <svg viewBox={`0 0 ${CHART_W} ${CHART_H}`} role="img" aria-label="高さ max|u| の時間変化（両対数）。破線は傾き −1/2。">
            {[1, 2, 4, 8, 16].map((t) => (
              <g key={t}>
                <line className="hs-grid" x1={lx(t)} x2={lx(t)} y1={PAD.top} y2={CHART_H - PAD.bottom} />
                <text className="hs-tick" x={lx(t)} y={CHART_H - 6} textAnchor="middle">
                  {t}
                </text>
              </g>
            ))}
            {[0.1, 1].map((y) => (
              <g key={y}>
                <line className="hs-grid" x1={PAD.left} x2={CHART_W - PAD.right} y1={ly(y)} y2={ly(y)} />
                <text className="hs-tick" x={PAD.left - 5} y={ly(y) + 3.5} textAnchor="end">
                  {y}
                </text>
              </g>
            ))}
            {ref && <path className="hs-ref" d={ref} />}
            {curve && <path className="hs-curve" d={curve} />}
          </svg>
          <figcaption>
            高さ <span className="num">max|<i className="mi">u</i>|</span>（縦）と時刻 <i className="mi">t</i>（横）、両対数。破線は傾き −1/2
          </figcaption>
        </figure>
      </div>
    </>
  );
}
