import { useEffect, useRef } from "react";
import { writeDomainColor, writeRealColor } from "../viz/colormap";
import { formatTick, onCanvasFontsReady, resolveColor, ticks } from "./plotText";
import type { Plane } from "./workerProtocol";

interface Props {
  plane: Plane;
  /** 明るさの基準（この |u| で最も明るい色。線グラフの塗り・時空図の帯と同じ値） */
  norm: number;
  /** "phase" なら色 = arg u・明るさ = |u|（domain coloring）、"magnitude" なら |u| の sequential */
  mode: "phase" | "magnitude";
  /** 線グラフと時空図の帯に出している断面の y（点線で示す） */
  sliceY: number;
  ariaLabel: string;
  /** カーソルを当てた点の (x, y, |u|, arg u)（外れたら null） */
  onProbe?: (p: { x: number; y: number; value: number; arg: number } | null) => void;
}

const MARGIN = { left: 30, right: 8, top: 6, bottom: 18 };

/**
 * 2 次元の場 u(x, y) を平面の図として描く canvas（2 次元の計算 nls2d のときだけ出す）。
 * 横 = x、縦 = y（上が正）。色の付け方は時空図の帯と同じ（src/viz/colormap.ts）。
 * 標本の間はなめらかに補間して拡大する（見た目だけ。値の読み出しは最も近い標本）。
 */
export default function PlanePlot({ plane, norm, mode, sliceY, ariaLabel, onProbe }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sizeRef = useRef({ w: 0, h: 0 });
  const imageRef = useRef<HTMLCanvasElement | null>(null);

  /** 図を置く正方形（canvas の中で中央に寄せる） */
  const box = () => {
    const { w, h } = sizeRef.current;
    const side = Math.max(0, Math.min(w - MARGIN.left - MARGIN.right, h - MARGIN.top - MARGIN.bottom));
    const left = MARGIN.left + Math.max(0, (w - MARGIN.left - MARGIN.right - side) / 2);
    return { left, top: MARGIN.top, side };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { w, h } = sizeRef.current;
    if (w === 0 || h === 0) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const { m, lo, step, re, im } = plane;
    // 標本 1 つを 1 画素にした画像（上の行が y の大きい側）
    const img = (imageRef.current ??= document.createElement("canvas"));
    if (img.width !== m || img.height !== m) {
      img.width = m;
      img.height = m;
    }
    const ictx = img.getContext("2d");
    if (!ictx) return;
    const data = ictx.createImageData(m, m);
    const px = data.data;
    for (let ky = 0; ky < m; ky++) {
      const row = (m - 1 - ky) * m;
      for (let kx = 0; kx < m; kx++) {
        const j = ky * m + kx;
        const o = (row + kx) * 4;
        if (mode === "phase") writeDomainColor(px, o, re[j]!, im[j]!, norm);
        else writeRealColor(px, o, Math.hypot(re[j]!, im[j]!), norm);
        px[o + 3] = 255;
      }
    }
    ictx.putImageData(data, 0, 0);

    const { left, top, side } = box();
    if (side <= 0) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    // 標本 k の中心を座標 lo + k·step に合わせる（画像の外側の半画素ぶんは範囲の外）
    const span = m * step;
    const x0 = lo - step / 2;
    const sx = (v: number) => left + ((v - x0) / span) * side;
    const sy = (v: number) => top + (1 - (v - x0) / span) * side;
    ctx.drawImage(img, left, top, side, side);

    const textColor = resolveColor(canvas, "--stage-dim");
    const axisColor = resolveColor(canvas, "--stage-axis");
    // 断面 y = sliceY（線グラフと時空図の帯に出している線）
    if (sliceY >= x0 && sliceY <= x0 + span) {
      const py = Math.round(sy(sliceY)) + 0.5;
      ctx.save();
      ctx.strokeStyle = axisColor;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(left, py);
      ctx.lineTo(left + side, py);
      ctx.stroke();
      ctx.restore();
    }
    // 目盛り（x は下、y は左）
    ctx.font = "12px KaTeX_Main, serif";
    ctx.fillStyle = textColor;
    const tk = ticks(x0, x0 + span, Math.max(2, Math.floor(side / 70)));
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const v of tk) ctx.fillText(formatTick(v), sx(v), top + side + 3);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const v of tk) ctx.fillText(formatTick(v), left - 5, sy(v));
    ctx.font = "italic 13px KaTeX_Math, serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText("y", 4, top);
  };

  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(draw);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      sizeRef.current = { w: r.width, h: r.height };
      drawRef.current();
    });
    ro.observe(canvas);
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onScheme = () => drawRef.current();
    mq.addEventListener("change", onScheme);
    const offFonts = onCanvasFontsReady(() => drawRef.current());
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", onScheme);
      offFonts();
    };
  }, []);

  const probe = (ev: React.PointerEvent<HTMLCanvasElement>) => {
    if (!onProbe) return;
    const { left, top, side } = box();
    const fx = (ev.nativeEvent.offsetX - left) / side;
    const fy = 1 - (ev.nativeEvent.offsetY - top) / side;
    if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return onProbe(null);
    const { m, lo, step, re, im } = plane;
    const kx = Math.min(m - 1, Math.floor(fx * m));
    const ky = Math.min(m - 1, Math.floor(fy * m));
    const j = ky * m + kx;
    onProbe({ x: lo + kx * step, y: lo + ky * step, value: Math.hypot(re[j]!, im[j]!), arg: Math.atan2(im[j]!, re[j]!) });
  };

  return (
    <canvas
      ref={canvasRef}
      className="plane-plot"
      role="img"
      aria-label={ariaLabel}
      onPointerMove={probe}
      onPointerLeave={() => onProbe?.(null)}
    />
  );
}
