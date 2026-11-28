import { useEffect, useId, useRef, useState } from "react";
import { A_DEFAULT, A_MAX, A_MIN, SLOPE_WINDOW, T_END } from "../hero/sim";
import { HERO_VIEWS, NARROW_QUERY } from "../hero/view";
import { STAGE } from "../viz/colormap";
import type { HeroRequest, HeroResponse } from "./hero.worker";

/**
 * トップの図「広がる／まとまる」。focusing 立方 NLS に Gauss 型の初期値 A e^{−x²/2} を置き、振幅 A だけを動かせる時空図と、
 * max|u| の両対数の曲線。画面の文の主張は src/hero/verify.test.ts が確かめる。
 *
 * - 最初は、ビルド時に既定の振幅で計算した静止画（image。src/viz/thumbnails.ts の heroPng）と曲線（series）を出す。
 *   JS が無いとき・読み込みの途中もこれが見える。静止画が下から描き進む動きは CSS（.hero-stage img）で、最初の 1 回だけ。
 *   prefers-reduced-motion では動かさない。
 * - 振幅を動かしたら、Web Worker（hero.worker.ts → src/hero/run.ts）で計算し、静止画の上の canvas に描き直す
 *   （短く描き進む。prefers-reduced-motion ではすぐ全体を出す）。Worker は最初に動かしたときに作る。
 */

const REVEAL_MS = 900;

/** log-log の図の範囲 */
const CHART = { t0: 0.5, t1: T_END, y0: 0.02, y1: 4 };
const CHART_W = 248;
const CHART_H = 132;
const PAD = { left: 30, right: 8, top: 8, bottom: 20 };

export interface HeroSeries {
  t: readonly number[];
  sup: readonly number[];
}

interface Props {
  /** 既定の振幅の静止画（横長・縦長）と、その代替テキスト */
  image: { wide: string; tall: string; alt: string };
  /** 既定の振幅の max|u| の時間変化（ビルド時に計算） */
  series: HeroSeries;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function formatA(a: number): string {
  return a.toFixed(1);
}

function canvasLabel(A: number): string {
  return `集束型の立方非線形 Schrödinger 方程式に、高さ ${formatA(A)} の Gauss 型の初期値を置いた時空図。横軸が位置 x、縦軸が時刻 t（下の 0 から上の ${T_END}）、明るさが |u|。`;
}

export default function HeroSpread({ image, series }: Props) {
  const [A, setA] = useState(A_DEFAULT);
  const [ready, setReady] = useState(false);
  const [result, setResult] = useState<HeroResponse>();
  /** 描き進んだ割合（0〜1） */
  const [reveal, setReveal] = useState(1);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offRef = useRef<HTMLCanvasElement | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const idRef = useRef(0);
  const touchedRef = useRef(false);
  const sliderId = useId();

  // 読み込みが済むまでつまみは動かせない（JS が無いときも動かない）
  useEffect(() => setReady(true), []);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  // 振幅を動かしたら計算を頼む（動かしている間は少し待つ）。最初の表示では頼まない（静止画を使う）
  useEffect(() => {
    if (!touchedRef.current) return;
    const t = window.setTimeout(() => {
      if (!workerRef.current) {
        const worker = new Worker(new URL("./hero.worker.ts", import.meta.url), { type: "module" });
        worker.onmessage = (ev: MessageEvent<HeroResponse>) => {
          if (ev.data.id !== idRef.current) return;
          const off = offRef.current ?? document.createElement("canvas");
          offRef.current = off;
          off.width = ev.data.width;
          off.height = ev.data.height;
          off.getContext("2d")!.putImageData(new ImageData(ev.data.rgba, ev.data.width, ev.data.height), 0, 0);
          setResult(ev.data);
        };
        workerRef.current = worker;
      }
      const view = HERO_VIEWS[window.matchMedia(NARROW_QUERY).matches ? "tall" : "wide"];
      idRef.current += 1;
      const req: HeroRequest = { id: idRef.current, A, width: view.canvas.width, height: view.canvas.height, xRange: view.xRange };
      workerRef.current.postMessage(req);
    }, 140);
    return () => window.clearTimeout(t);
  }, [A]);

  // 計算が届いたら短く描き進める
  useEffect(() => {
    if (!result) return;
    if (prefersReducedMotion()) {
      setReveal(1);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const f = Math.min(1, (now - start) / REVEAL_MS);
      setReveal(1 - Math.pow(1 - f, 3));
      if (f < 1) raf = requestAnimationFrame(tick);
    };
    setReveal(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result]);

  // canvas に描く（描き進んだ下の部分だけ。上はステージの色で塗り、下の静止画を隠す）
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
      ctx.fillStyle = STAGE;
      ctx.fillRect(0, 0, w, h);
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

  // log-log の曲線（描き直したあとは、描き進んだ時刻まで）
  const lx = (t: number) => PAD.left + ((Math.log(t) - Math.log(CHART.t0)) / (Math.log(CHART.t1) - Math.log(CHART.t0))) * (CHART_W - PAD.left - PAD.right);
  const ly = (y: number) =>
    PAD.top + (1 - (Math.log(Math.min(CHART.y1, Math.max(CHART.y0, y))) - Math.log(CHART.y0)) / (Math.log(CHART.y1) - Math.log(CHART.y0))) * (CHART_H - PAD.top - PAD.bottom);
  const ts: ArrayLike<number> = result ? result.t : series.t;
  const sups: ArrayLike<number> = result ? result.supNorm : series.sup;
  const shownT = result ? ts[ts.length - 1]! * reveal : Infinity;
  const pts: string[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]!;
    if (t < CHART.t0 || t > shownT + 1e-9) continue;
    pts.push(`${lx(t).toFixed(1)},${ly(sups[i]!).toFixed(1)}`);
  }
  const curve = pts.length > 1 ? `M${pts.join("L")}` : "";
  // 傾き −1/2 の参照線: 窓の始め t = SLOPE_WINDOW[0] で曲線と同じ値から
  const [w0, w1] = SLOPE_WINDOW;
  let i0 = 0;
  for (let i = 1; i < ts.length; i++) if (Math.abs(ts[i]! - w0) < Math.abs(ts[i0]! - w0)) i0 = i;
  const s0 = sups[i0]!;
  const ref = `M${lx(w0).toFixed(1)},${ly(s0).toFixed(1)}L${lx(w1).toFixed(1)},${ly(s0 * Math.sqrt(w0 / w1)).toFixed(1)}`;
  const redrawn = result !== undefined;

  return (
    <figure className="hero-figure">
      <div className="hero-stage">
        <picture>
          <source media={NARROW_QUERY} srcSet={image.tall} />
          <img
            src={image.wide}
            width={HERO_VIEWS.wide.image.width}
            height={HERO_VIEWS.wide.image.height}
            alt={image.alt}
            fetchPriority="high"
            aria-hidden={redrawn ? true : undefined}
          />
        </picture>
        <span className="hero-cursor" aria-hidden="true"></span>
        <canvas ref={canvasRef} className="hs-canvas" hidden={!redrawn} role="img" aria-label={canvasLabel(result?.A ?? A)} />
      </div>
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
            disabled={!ready}
            onChange={(e) => {
              touchedRef.current = true;
              setA(Number(e.currentTarget.value));
            }}
            aria-valuetext={`A = ${formatA(A)}`}
          />
          <div className="hs-ends" aria-hidden="true">
            <span>広がる</span>
            <span>まとまる</span>
          </div>
        </div>
        <div className="hs-chart">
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
            <path className="hs-ref" d={ref} />
            {curve && <path className="hs-curve" d={curve} />}
          </svg>
          <p className="hs-caption">
            高さ <span className="num">max|<i className="mi">u</i>|</span>（縦）と時刻 <i className="mi">t</i>（横）、両対数。破線は傾き −1/2
          </p>
        </div>
      </div>
    </figure>
  );
}
