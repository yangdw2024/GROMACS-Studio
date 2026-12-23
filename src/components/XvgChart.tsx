import React, { useMemo, useState } from "react";
import type { XvgData } from "../types/gromacs";

interface XvgChartProps {
  data: XvgData | null;
}

const PALETTE = ["#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#a78bfa"];

export const XvgChart: React.FC<XvgChartProps> = ({ data }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const bounds = useMemo(() => {
    if (!data || data.series.length === 0) return null;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const s of data.series) {
      for (const [x, y] of s.points) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (!Number.isFinite(minX)) return null;
    if (maxX === minX) maxX = minX + 1;
    if (maxY === minY) maxY = minY + 1;
    return { minX, maxX, minY, maxY };
  }, [data]);

  if (!data || !bounds) {
    return (
      <div
        className="h-64 rounded-xl border border-dashed flex items-center justify-center text-xs"
        style={{ borderColor: "var(--border-strong)", color: "var(--text-muted)" }}
      >
        No XVG data loaded
      </div>
    );
  }

  const W = 680;
  const H = 250;
  const pad = { l: 54, r: 20, t: 28, b: 38 };
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;

  const mapX = (x: number) => pad.l + ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * plotW;
  const mapY = (y: number) => pad.t + plotH - ((y - bounds.minY) / (bounds.maxY - bounds.minY)) * plotH;

  const firstSeries = data.series[0]?.points ?? [];
  const hoveredPt = hoverIdx !== null ? firstSeries[hoverIdx] : null;

  return (
    <div
      className="rounded-xl p-3"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid var(--border-subtle)",
        color: "#0f172a",
      }}
    >
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-bold" style={{ color: "#0f172a" }}>{data.title}</div>
        <div className="flex items-center gap-3 text-[11px]" style={{ color: "#334155" }}>
          {data.series.map((s, idx) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
              />
              {s.label}
            </span>
          ))}
        </div>
      </div>
      <div className="w-full max-w-full overflow-hidden">
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto block select-none"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W - pad.l;
          if (relX < 0 || relX > plotW || firstSeries.length === 0) {
            setHoverIdx(null);
            return;
          }
          const idx = Math.round((relX / plotW) * (firstSeries.length - 1));
          setHoverIdx(Math.max(0, Math.min(firstSeries.length - 1, idx)));
        }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = pad.t + plotH * t;
          const val = bounds.maxY - (bounds.maxY - bounds.minY) * t;
          return (
            <g key={t}>
              <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={pad.l - 6} y={y + 3} textAnchor="end" fontSize="10" fill="#334155">
                {val.toFixed(2)}
              </text>
            </g>
          );
        })}

        {data.series.map((s, idx) => {
          const pathD = s.points
            .map(([x, y], i) => `${i === 0 ? "M" : "L"} ${mapX(x).toFixed(1)} ${mapY(y).toFixed(1)}`)
            .join(" ");
          return (
            <path
              key={s.label}
              d={pathD}
              fill="none"
              stroke={PALETTE[idx % PALETTE.length]}
              strokeWidth={2}
            />
          );
        })}

        {hoveredPt && (
          <g>
            <line
              x1={mapX(hoveredPt[0])}
              y1={pad.t}
              x2={mapX(hoveredPt[0])}
              y2={H - pad.b}
              stroke="#64748b"
              strokeDasharray="3 3"
            />
            <circle cx={mapX(hoveredPt[0])} cy={mapY(hoveredPt[1])} r={4} fill="#38bdf8" />
          </g>
        )}

        <text x={W / 2} y={H - 8} textAnchor="middle" fontSize="10" fill="#334155">
          {data.x_label}
        </text>
        <text
          x={14}
          y={H / 2}
          textAnchor="middle"
          fontSize="10"
          fill="#334155"
          transform={`rotate(-90 14 ${H / 2})`}
        >
          {data.y_label}
        </text>
      </svg>
      </div>
      {hoveredPt && (
        <div className="mt-1 text-[11px] font-mono text-right" style={{ color: "#1d4ed8" }}>
          x={hoveredPt[0].toFixed(2)}, y={hoveredPt[1].toFixed(4)}
        </div>
      )}
    </div>
  );
};
