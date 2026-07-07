"use client";

import { useMemo, useRef, useState } from "react";

/**
 * Lightweight SVG charts for the analytics page, following the platform's
 * chart specs: thin marks, 2px lines, recessive hairline grid, hover
 * crosshair + tooltip, zero-baseline polarity bars with 2px gaps.
 * Each chart shows a single series, so the section title names it (no legend).
 */

const W = 640;
const H = 220;
const PAD = { top: 12, right: 12, bottom: 24, left: 56 };

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) return [min];
  const span = max - min;
  const step = Math.pow(10, Math.floor(Math.log10(span / count)));
  const err = (span / count) / step;
  const mult = err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1;
  const s = step * mult;
  const ticks: number[] = [];
  for (let v = Math.ceil(min / s) * s; v <= max; v += s) ticks.push(v);
  return ticks;
}

const fmtMoney = (v: number, step = 1) => {
  // Show enough decimals that adjacent ticks stay distinct at small ranges.
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
};

export function EquityCurve({ points }: { points: { time: number; equity: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const { path, xs, ys, ticks, min, max } = useMemo(() => {
    if (points.length < 2) return { path: "", xs: [] as number[], ys: [] as number[], ticks: [] as number[], min: 0, max: 0 };
    const values = points.map((p) => p.equity);
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const pad = (hi - lo || hi * 0.01 || 1) * 0.08;
    const min = lo - pad;
    const max = hi + pad;
    const x = (i: number) => PAD.left + (i / (points.length - 1)) * (W - PAD.left - PAD.right);
    const y = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);
    const xs = points.map((_, i) => x(i));
    const ys = values.map(y);
    const path = xs.map((px, i) => `${i === 0 ? "M" : "L"}${px.toFixed(1)},${ys[i].toFixed(1)}`).join(" ");
    return { path, xs, ys, ticks: niceTicks(min, max), min, max };
  }, [points]);

  if (points.length < 2) {
    return <p className="py-8 text-center text-xs text-[var(--muted)]">Not enough closed trades to draw an equity curve yet.</p>;
  }

  const yOf = (v: number) => PAD.top + (1 - (v - min) / (max - min)) * (H - PAD.top - PAD.bottom);

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestDist = Infinity;
    xs.forEach((x, i) => {
      const d = Math.abs(x - px);
      if (d < bestDist) { bestDist = d; best = i; }
    });
    setHover(best);
  };

  return (
    <div className="relative">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label="Equity curve over time"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={yOf(t)} y2={yOf(t)} stroke="var(--grid)" strokeWidth="1" />
            <text x={PAD.left - 6} y={yOf(t) + 3} textAnchor="end" fontSize="10" fill="var(--muted)">
              {fmtMoney(t, ticks.length > 1 ? ticks[1] - ticks[0] : 1)}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
        {hover !== null && (
          <g>
            <line x1={xs[hover]} x2={xs[hover]} y1={PAD.top} y2={H - PAD.bottom} stroke="var(--muted)" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={xs[hover]} cy={ys[hover]} r="4" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div
          className="num pointer-events-none absolute rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-2 py-1 text-[11px]"
          style={{
            left: `${(xs[hover] / W) * 100}%`,
            top: 0,
            transform: xs[hover] > W * 0.7 ? "translateX(-110%)" : "translateX(8px)",
          }}
        >
          <div className="text-[var(--muted)]">{new Date(points[hover].time).toLocaleDateString()}</div>
          <div className="font-semibold">{fmtMoney(points[hover].equity)}</div>
        </div>
      )}
    </div>
  );
}

export function PnlBars({ data }: { data: { label: string; pnl: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);

  if (data.length === 0) {
    return <p className="py-8 text-center text-xs text-[var(--muted)]">No P/L history yet.</p>;
  }

  const values = data.map((d) => d.pnl);
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const span = hi - lo || 1;
  const yOf = (v: number) => PAD.top + (1 - (v - lo) / span) * (H - PAD.top - PAD.bottom);
  const zero = yOf(0);
  const innerW = W - PAD.left - PAD.right;
  const step = innerW / data.length;
  const barW = Math.max(3, Math.min(28, step - 2)); // 2px surface gap between bars
  const ticks = niceTicks(lo, hi);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Profit and loss by period">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={yOf(t)} y2={yOf(t)} stroke="var(--grid)" strokeWidth="1" />
            <text x={PAD.left - 6} y={yOf(t) + 3} textAnchor="end" fontSize="10" fill="var(--muted)">
              {fmtMoney(t, ticks.length > 1 ? ticks[1] - ticks[0] : 1)}
            </text>
          </g>
        ))}
        <line x1={PAD.left} x2={W - PAD.right} y1={zero} y2={zero} stroke="var(--muted)" strokeWidth="1" />
        {data.map((d, i) => {
          const x = PAD.left + i * step + (step - barW) / 2;
          const y = d.pnl >= 0 ? yOf(d.pnl) : zero;
          const h = Math.max(1, Math.abs(yOf(d.pnl) - zero));
          const r = Math.min(4, barW / 2, h); // rounded data-end, square at the baseline
          const up = d.pnl >= 0;
          const pathD = up
            ? `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + barW - r} Q${x + barW},${y} ${x + barW},${y + r} V${y + h} Z`
            : `M${x},${y} V${y + h - r} Q${x},${y + h} ${x + r},${y + h} H${x + barW - r} Q${x + barW},${y + h} ${x + barW},${y + h - r} V${y} Z`;
          return (
            <path
              key={d.label}
              d={pathD}
              fill={up ? "var(--up)" : "var(--down)"}
              opacity={hover === null || hover === i ? 1 : 0.45}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
        {data.length <= 16 &&
          data.map((d, i) => (
            <text
              key={`l-${d.label}`}
              x={PAD.left + i * step + step / 2}
              y={H - 8}
              textAnchor="middle"
              fontSize="9"
              fill="var(--muted)"
            >
              {d.label.slice(5)}
            </text>
          ))}
      </svg>
      {hover !== null && (
        <div
          className="num pointer-events-none absolute rounded border border-[var(--hairline)] bg-[var(--surface-2)] px-2 py-1 text-[11px]"
          style={{
            left: `${((PAD.left + hover * step + step / 2) / W) * 100}%`,
            top: 0,
            transform: hover > data.length * 0.7 ? "translateX(-110%)" : "translateX(8px)",
          }}
        >
          <div className="text-[var(--muted)]">{data[hover].label}</div>
          <div className="font-semibold" style={{ color: data[hover].pnl >= 0 ? "var(--up)" : "var(--down)" }}>
            {data[hover].pnl >= 0 ? "+" : ""}
            {fmtMoney(data[hover].pnl)}
          </div>
        </div>
      )}
    </div>
  );
}
