import type { DailyBucket } from "@/lib/types";

const SUBMITTED = "#1a1919";
const SKIPPED = "#6d6c6b";
const FAILED = "#d2cecb";

export function DailyVolumeChart({ daily }: { daily: DailyBucket[] }) {
  const width = 680;
  const height = 280;
  const pad = { top: 8, right: 4, bottom: 8, left: 4 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const max = Math.max(1, ...daily.map((day) => day.submitted + day.skipped + day.failed));
  const ticks = [max, Math.round(max / 2), 0];
  const gap = 8;
  const barW = Math.max(8, (innerW - gap * (daily.length - 1)) / daily.length);

  return (
    <div>
      <div className="chart-plot">
        <div className="chart-y tabular" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick}>{tick}</span>
          ))}
        </div>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="Fourteen-day submitted, skipped, and failed volume"
          className="chart-svg"
        >
          {ticks.map((tick) => {
            const y = pad.top + innerH - (tick / max) * innerH;
            return (
              <line
                key={tick}
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#dfdddb"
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
              <g key={day.date}>
                <title>
                  {`${day.label}: ${day.submitted} submitted, ${day.skipped} skipped, ${day.failed} failed`}
                </title>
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
                    />
                  );
                })}
                {total === 0 ? (
                  <rect x={x} y={pad.top + innerH - 1} width={barW} height={1} fill="#d2cecb" />
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
      <div className="chart-x tabular" aria-hidden="true">
        {daily.map((day) => (
          <span key={day.date}>{day.label.split(" ")[1]}</span>
        ))}
      </div>
      <div className="legend">
        <span>
          <i className="swatch" style={{ background: SUBMITTED }} />
          Submitted
        </span>
        <span>
          <i className="swatch" style={{ background: SKIPPED }} />
          Skipped
        </span>
        <span>
          <i className="swatch" style={{ background: FAILED, outline: "1px solid #1a1919" }} />
          Failed
        </span>
      </div>
    </div>
  );
}
