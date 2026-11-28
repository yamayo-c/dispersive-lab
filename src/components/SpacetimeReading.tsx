import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import type { ReadingPanelData } from "./reading.worker";

/**
 * 「時空図の読み方」の本文の図。ページの「やってみる」の 3 つの組（止まった山・動く山・広がる波束）の時空図を並べ、
 * 共通の時刻 t を 1 つ選ぶと、各時空図のその高さの横線と、その時刻の波形 |u(·, t)| を上に出す。
 *
 * 計算は Web Worker（reading.worker.ts → readingRun.ts。検証テストと同じ関数）で行い、ここでは並べて描くだけ。
 * 波形は時空図のその行の値（solver のその時刻の解を表示の列に補間したもの）をそのまま線にしている。
 * 時刻は、下のつまみ（キーボードでも動かせる）か、時空図のクリック・ドラッグで選ぶ。
 */

/** 各図の下に添える読み方（主張は verify.test.ts の「[やってみる] …」のテストが確かめる） */
const CAPTIONS: Record<string, string> = {
  止まった山: "縦にまっすぐな線。その場にとどまり、高さも形も変わらない。",
  動く山: "斜めの線。一定の速さで進み、傾きが速さを表す（t = 8 で x = 8）。",
  広がる波束: "上へ開く扇形。広がりながら低くなる。",
};

const WAVE_W = 300;
const WAVE_H = 92;
const WAVE_PAD = { top: 8, bottom: 6 };

function fmt(v: number, digits = 2): string {
  return v.toFixed(digits).replace("-", "−");
}

export default function SpacetimeReading() {
  const [panels, setPanels] = useState<ReadingPanelData[]>();
  const [error, setError] = useState<string>();
  /** 選んだ時刻の行（下 = 0 から数える。0 が t = 0） */
  const [step, setStep] = useState<number>();
  const sliderId = useId();

  useEffect(() => {
    const worker = new Worker(new URL("./reading.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev: MessageEvent<ReadingPanelData[]>) => {
      setPanels(ev.data);
      setStep((s) => s ?? Math.round((ev.data[0]!.height - 1) / 2));
      worker.terminate();
    };
    worker.onerror = (ev) => setError(ev.message || "Worker でエラーが起きた");
    worker.postMessage(null);
    return () => worker.terminate();
  }, []);

  if (error) {
    return (
      <div className="sim-error" role="alert">
        図を計算できませんでした: {error}
      </div>
    );
  }
  if (!panels || step === undefined) {
    return <div className="sim-loading">図を計算しています…</div>;
  }

  const rows = panels[0]!.height;
  const y = rows - 1 - step;
  const t = panels[0]!.t[y]!;
  const tEnd = panels[0]!.t[0]!;

  return (
    <figure className="sr">
      <div className="sr-grid">
        {panels.map((p) => (
          <Panel key={p.label} panel={p} row={y} onSeek={(s) => setStep(s)} />
        ))}
      </div>
      <div className="sr-control">
        <label htmlFor={sliderId}>
          時刻 <i className="mi">t</i>
          <output htmlFor={sliderId} className="num">
            {fmt(t)}
          </output>
        </label>
        <input
          id={sliderId}
          type="range"
          min={0}
          max={rows - 1}
          step={1}
          value={step}
          onChange={(e) => setStep(Number(e.currentTarget.value))}
          aria-valuetext={`t = ${fmt(t)}`}
        />
        <div className="sr-ends" aria-hidden="true">
          <span>0</span>
          <span>{fmt(tEnd, 0)}</span>
        </div>
      </div>
      <figcaption>
        下の 3 枚が時空図（横が位置 <i className="mi">x</i>、縦が時刻 <i className="mi">t</i> で下から上へ、明るさが |<i className="mi">u</i>|）。
        つまみか時空図で時刻を選ぶと、その高さの横線と、その時刻の波形（上の実線）が出る。破線は <i className="mi">t</i> = 0 の波形。
      </figcaption>
    </figure>
  );
}

function Panel({ panel: p, row, onSeek }: { panel: ReadingPanelData; row: number; onSeek: (step: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = p.width;
    canvas.height = p.height;
    canvas.getContext("2d")!.putImageData(new ImageData(p.rgba, p.width, p.height), 0, 0);
  }, [p]);

  const line = (y: number) => {
    const pts: string[] = [];
    const span = WAVE_H - WAVE_PAD.top - WAVE_PAD.bottom;
    for (let c = 0; c < p.width; c++) {
      const v = Math.min(p.magnitude[y * p.width + c]! / p.yMax, 1.05);
      pts.push(`${((c / (p.width - 1)) * WAVE_W).toFixed(1)},${(WAVE_H - WAVE_PAD.bottom - v * span).toFixed(1)}`);
    }
    return `M${pts.join("L")}`;
  };
  let height = 0;
  for (let c = 0; c < p.width; c++) height = Math.max(height, p.magnitude[row * p.width + c]!);
  const t = p.t[row]!;

  const seek = (ev: PointerEvent<HTMLDivElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const f = 1 - (ev.clientY - rect.top) / rect.height;
    onSeek(Math.min(p.height - 1, Math.max(0, Math.round(f * (p.height - 1)))));
  };
  const [x0, x1] = p.xRange;
  const zeroAt = `${((0 - x0) / (x1 - x0)) * 100}%`;

  return (
    <div className="sr-panel">
      <p className="sr-title">
        <span>{p.label}</span>
        <span className="sr-height">
          高さ <span className="num">{fmt(height)}</span>
        </span>
      </p>
      <svg
        className="sr-wave"
        viewBox={`0 0 ${WAVE_W} ${WAVE_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${p.label}: 時刻 t = ${fmt(t)} の波形 |u|。高さ ${fmt(height)}。破線は t = 0 の波形`}
      >
        <line className="sr-base" x1={0} x2={WAVE_W} y1={WAVE_H - WAVE_PAD.bottom} y2={WAVE_H - WAVE_PAD.bottom} />
        <path className="sr-initial" d={line(p.height - 1)} />
        <path className="sr-now" d={line(row)} />
      </svg>
      <div
        className="sr-st"
        onPointerDown={(ev) => {
          dragRef.current = true;
          ev.currentTarget.setPointerCapture(ev.pointerId);
          seek(ev);
        }}
        onPointerMove={(ev) => dragRef.current && seek(ev)}
        onPointerUp={() => (dragRef.current = false)}
        onPointerCancel={() => (dragRef.current = false)}
      >
        <canvas ref={canvasRef} role="img" aria-label={`${p.label}の時空図。横が位置 x（${fmt(x0, 0)} から ${fmt(x1, 0)}）、縦が時刻 t（下の 0 から上の ${fmt(p.t[0]!, 0)}）、明るさが |u|`} />
        <span className="sr-cursor" style={{ top: `${(row / (p.height - 1)) * 100}%` }} aria-hidden="true" />
        <span className="sr-zero" style={{ left: zeroAt }} aria-hidden="true" />
        <span className="sr-tlab sr-tlab-top" aria-hidden="true">
          <i className="mi">t</i> = {fmt(p.t[0]!, 0)}
        </span>
        <span className="sr-tlab sr-tlab-bottom" aria-hidden="true">
          <i className="mi">t</i> = 0
        </span>
      </div>
      <div className="sr-xaxis" aria-hidden="true">
        <span>{fmt(x0, 0)}</span>
        <span>
          <i className="mi">x</i> = 0
        </span>
        <span>{fmt(x1, 0)}</span>
      </div>
      <p className="sr-cap">{CAPTIONS[p.label]}</p>
    </div>
  );
}
