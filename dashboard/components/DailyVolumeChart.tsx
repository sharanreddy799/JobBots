"use client";

import { useState } from "react";
import type { DailyBucket } from "@/lib/types";

const SUBMITTED = "#d0d6e0";
const SKIPPED = "#8a8f98";
const FAILED = "#5e6ad2";

export function DailyVolumeChart({ daily }: { daily: DailyBucket[] }) {
  const [hover, setHover] = useState<{
    x: number;
    y: number;
    day: DailyBucket;
  } | null>(null);

  const width = 640;
  const height = 220;
  const pad = { top: 8, right: 4, bottom: 8, left: 4 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...daily.map((day) => day.submitted + day.skipped + day.failed));
  const gap = 6;
  const barW = Math.max(6, (innerW - gap * (daily.length - 1)) / daily.length);

  return (
    <div className="chart-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Fourteen-day submitted, skipped, and failed volume"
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
            { h: submittedH, fill: SUBMITTED, key: "submitted" },
            { h: skippedH, fill: SKIPPED, key: "skipped" },
            { h: failedH, fill: FAILED, key: "failed" },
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
              {total === 0 ? (
                <rect x={x} y={pad.top + innerH - 1} width={barW} height={1} fill="#34343a" />
              ) : null}
            </g>
          );
        })}
      </svg>
      {hover ? (
        <div className="chart-tip tabular" style={{ left: hover.x, top: hover.y }}>
          {hover.day.label}: {hover.day.submitted} submitted · {hover.day.skipped} skipped ·{" "}
          {hover.day.failed} failed
        </div>
      ) : null}
      <div className="header-meta" style={{ display: "flex", gap: 12, marginTop: 6 }}>
        <span>
          <i className="status-dot" style={{ background: SUBMITTED }} />
          Submitted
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
