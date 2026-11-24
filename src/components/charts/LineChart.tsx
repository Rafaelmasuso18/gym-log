"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cx } from "../ui";

export interface ChartPoint {
  x: string; // YYYY-MM-DD
  y: number;
}

export interface ChartSeries {
  label: string;
  points: ChartPoint[];
  kind?: "line" | "dots";
  muted?: boolean;
}

const DAY = 86_400_000;
const toT = (s: string) => Date.parse(`${s}T12:00:00Z`);

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.05);
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const rawStep = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 0.999; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/**
 * Gráfica de líneas en SVG puro (sin librerías): accesible, con el color de acento del contexto
 * (var(--accent-line)), puntos tocables con valor y compatible con modo oscuro.
 */
export function LineChart({
  series,
  height = 220,
  format,
  formatX,
  ariaLabel,
  className,
  area = true,
}: {
  series: ChartSeries[];
  height?: number;
  format: (v: number) => string;
  formatX: (d: string) => string;
  ariaLabel: string;
  className?: string;
  area?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const [hover, setHover] = useState<{ s: number; i: number } | null>(null);
  const gid = useId().replace(/:/g, "");

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, el.clientWidth)));
    ro.observe(el);
    setWidth(Math.max(240, el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    const all = series.flatMap((s) => s.points);
    if (!all.length) return null;
    const ts = all.map((p) => toT(p.x));
    let tMin = Math.min(...ts);
    let tMax = Math.max(...ts);
    if (tMin === tMax) {
      tMin -= 3 * DAY;
      tMax += 3 * DAY;
    }
    const ys = all.map((p) => p.y);
    const ticks = niceTicks(Math.min(...ys), Math.max(...ys));
    return { tMin, tMax, ticks, yMin: ticks[0], yMax: ticks[ticks.length - 1] };
  }, [series]);

  if (!geo) return null;
  const m = { l: 44, r: 12, t: 12, b: 26 };
  const w = width - m.l - m.r;
  const h = height - m.t - m.b;
  const X = (s: string) => m.l + ((toT(s) - geo.tMin) / (geo.tMax - geo.tMin)) * w;
  const Y = (v: number) => m.t + h - ((v - geo.yMin) / (geo.yMax - geo.yMin || 1)) * h;

  const xTicks = [0, 0.5, 1].map((f) => new Date(geo.tMin + f * (geo.tMax - geo.tMin)).toISOString().slice(0, 10));
  const hp = hover ? series[hover.s].points[hover.i] : null;

  function onMove(clientX: number, rect: DOMRect) {
    const px = clientX - rect.left;
    let best: { s: number; i: number; d: number } | null = null;
    series.forEach((s, si) => {
      if (s.muted) return;
      s.points.forEach((p, i) => {
        const d = Math.abs(X(p.x) - px);
        if (!best || d < best.d) best = { s: si, i, d };
      });
    });
    if (best) setHover({ s: (best as { s: number }).s, i: (best as { i: number }).i });
  }

  return (
    <div ref={wrap} className={cx("relative w-full select-none", className)}>
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={ariaLabel}
        className="touch-pan-y overflow-visible"
        onPointerMove={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => onMove(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--accent-line)" stopOpacity="0.28" />
            <stop offset="1" stopColor="var(--accent-line)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {geo.ticks.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={width - m.r} y1={Y(v)} y2={Y(v)} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 4" />
            <text x={m.l - 8} y={Y(v) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" className="tabular-nums">
              {format(v)}
            </text>
          </g>
        ))}
        {xTicks.map((d, i) => (
          <text key={d + i} x={X(d)} y={height - 6} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} fontSize="11" fill="var(--muted)">
            {formatX(d)}
          </text>
        ))}
        {series.map((s, si) => {
          const pts = [...s.points].sort((a, b) => a.x.localeCompare(b.x));
          const color = s.muted ? "var(--muted)" : "var(--accent-line)";
          if (s.kind === "dots") {
            return (
              <g key={si}>
                {pts.map((p, i) => (
                  <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={3.2} fill={color} opacity={0.45} />
                ))}
              </g>
            );
          }
          const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
          const areaD = pts.length > 1 ? `${d} L${X(pts[pts.length - 1].x).toFixed(1)},${(m.t + h).toFixed(1)} L${X(pts[0].x).toFixed(1)},${(m.t + h).toFixed(1)} Z` : "";
          return (
            <g key={si}>
              {area && !s.muted && areaD && <path d={areaD} fill={`url(#g${gid})`} />}
              <path d={d} fill="none" stroke={color} strokeWidth={s.muted ? 2 : 3} strokeLinecap="round" strokeLinejoin="round" />
              {pts.length <= 40 &&
                !s.muted &&
                pts.map((p, i) => <circle key={i} cx={X(p.x)} cy={Y(p.y)} r={3.5} fill="var(--surface)" stroke={color} strokeWidth="2" />)}
            </g>
          );
        })}
        {hp && (
          <g>
            <line x1={X(hp.x)} x2={X(hp.x)} y1={m.t} y2={m.t + h} stroke="var(--accent-line)" strokeWidth="1.5" opacity="0.5" />
            <circle cx={X(hp.x)} cy={Y(hp.y)} r={6} fill="var(--accent-line)" stroke="var(--surface)" strokeWidth="3" />
          </g>
        )}
      </svg>
      {hp && (
        <div
          className="pointer-events-none absolute top-0 -translate-x-1/2 rounded-xl bg-fg px-2.5 py-1.5 text-xs font-semibold text-bg shadow-float"
          style={{ left: Math.min(Math.max(X(hp.x), 50), width - 50) }}
        >
          {format(hp.y)} · {formatX(hp.x)}
        </div>
      )}
    </div>
  );
}
