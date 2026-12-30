"use client";

import { useState } from "react";
import type { DailyBucket } from "@/lib/types";

const APPLIED = "#d0d6e0";
const TRACTION = "#27a644";
const SKIPPED = "#8a8f98";
const FAILED = "#5e6ad2";

export function DailyVolumeChart({
  daily,
  appliedInRange,
  tractionInRange,
}: {
  daily: DailyBucket[];
  appliedInRange: number;
  tractionInRange: number;
}) {
  const [hover, setHover] = useState<{
    x: number;
    y: number;
    day: DailyBucket;
  } | null>(null);

  const width = 640;
  const height = 220;
  const pad = { top: 16, right: 4, bottom: 8, left: 4 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(
    1,
    ...daily.map((day) => Math.max(day.submitted + day.skipped + day.failed, day.traction)),
  );
  const gap = 6;
  const barW = Math.max(6, (innerW - gap * (daily.length - 1)) / daily.length);
  const showBarLabels = barW >= 16;
  const showTractionLabels = barW >= 12;

  const tractionPoints = daily.map((day, index) => {
    const x = pad.left + index * (barW + gap) + barW / 2;
    const y = pad.top + innerH - (day.traction / max) * innerH;
    return { x, y, day };
  });
  const tractionPath = tractionPoints
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");

  return (
    <div className="chart-wrap">
      <div className="volume-legend tabular">
        <span className="volume-stat">
          <i className="status-dot" style={{ background: APPLIED }} />
          Applied {appliedInRange}
        </span>
        <span className="volume-stat">
          <i className="status-dot" style={{ background: TRACTION }} />
          Traction {tractionInRange}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Applied ${appliedInRange} and traction ${tractionInRange} over the selected range`}
        className="h-full w-full"
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((ratio) => {
          const y = pad.top + innerH - ratio * innerH;
          return (
            <line
              key={ratio}
              x1={pad.left}
              x2={width - pad.right}
              y1={y}
              y2={y}
              stroke="#23252a"
              strokeWidth="1"
            />
          );
        })}
        {daily.map((day, index) => {
          const total = day.submitted + day.skipped + day.failed;
          const x = pad.left + index * (barW + gap);
          const submittedH = (day.submitted / max) * innerH;
          const skippedH = (day.skipped / max) * innerH;
          const failedH = (day.failed / max) * innerH;
          let y = pad.top + innerH;
          const segments = [
            { h: submittedH, fill: APPLIED, key: "submitted", value: day.submitted },
            { h: skippedH, fill: SKIPPED, key: "skipped", value: day.skipped },
            { h: failedH, fill: FAILED, key: "failed", value: day.failed },
          ];
          return (
            <g
              key={day.date}
              onMouseMove={(event) => {
                const bounds = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
                if (!bounds) return;
                setHover({
                  x: event.clientX - bounds.left + 12,
                  y: event.clientY - bounds.top + 12,
                  day,
                });
              }}
            >
              {segments.map((segment) => {
                y -= segment.h;
                if (segment.h <= 0) return null;
                return (
                  <rect
                    key={segment.key}
                    x={x}
                    y={y}
                    width={barW}
                    height={segment.h}
                    fill={segment.fill}
                    rx="1"
                  />
                );
              })}
              {showBarLabels && day.submitted > 0 && submittedH >= 12 ? (
                <text
                  x={x + barW / 2}
                  y={pad.top + innerH - submittedH + 11}
                  textAnchor="middle"
                  fill="#010102"
                  fontSize="9"
                  fontWeight="600"
                >
                  {day.submitted}
                </text>
              ) : null}
              {total === 0 ? (
                <rect x={x} y={pad.top + innerH - 1} width={barW} height={1} fill="#34343a" />
              ) : null}
            </g>
          );
        })}
        {tractionPath ? (
          <path d={tractionPath} fill="none" stroke={TRACTION} strokeWidth="1.5" />
        ) : null}
        {tractionPoints.map((point) =>
          point.day.traction > 0 ? (
            <g key={`traction-${point.day.date}`}>
              <circle cx={point.x} cy={point.y} r="3" fill={TRACTION} />
              {showTractionLabels ? (
                <text
                  x={point.x}
                  y={Math.max(10, point.y - 6)}
                  textAnchor="middle"
                  fill={TRACTION}
                  fontSize="9"
                  fontWeight="600"
                >
                  {point.day.traction}
                </text>
              ) : null}
            </g>
          ) : null,
        )}
      </svg>
      {hover ? (
        <div className="chart-tip tabular" style={{ left: hover.x, top: hover.y }}>
          {hover.day.label}: {hover.day.submitted} applied · {hover.day.traction} traction ·{" "}
          {hover.day.skipped} skipped · {hover.day.failed} failed
        </div>
      ) : null}
      <div className="header-meta" style={{ display: "flex", gap: 12, marginTop: 6 }}>
        <span>
          <i className="status-dot" style={{ background: APPLIED }} />
          Applied
        </span>
        <span>
          <i className="status-dot" style={{ background: TRACTION }} />
          Traction
        </span>
        <span>
          <i className="status-dot" style={{ background: SKIPPED }} />
          Skipped
        </span>
        <span>
          <i className="status-dot" style={{ background: FAILED }} />
          Failed
        </span>
      </div>
    </div>
  );
}
