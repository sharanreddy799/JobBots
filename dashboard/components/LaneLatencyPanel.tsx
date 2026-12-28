import type { LaneBucket, LatencyBucket, SkipReason } from "@/lib/types";

function formatLatency(value: number): string {
  if (value < 0) return "—";
  if (value < 60) return `${value.toFixed(1)} min`;
  return `${(value / 60).toFixed(1)} hr`;
}

export function LaneLatencyPanel({
  lanes,
  latency,
  reasons,
}: {
  lanes: LaneBucket[];
  latency: LatencyBucket[];
  reasons: SkipReason[];
}) {
  const laneMax = Math.max(1, ...lanes.map((lane) => lane.submitted + lane.skipped + lane.failed));
  const latencyMax = Math.max(1, ...latency.map((bucket) => bucket.count));
  const reasonMax = Math.max(1, ...reasons.map((item) => item.count));

  return (
    <div className="grid gap-6">
      <div>
        <p className="section-copy">Lane throughput, last 14 PT days</p>
        {lanes.length ? (
          <ul className="mt-3 grid gap-3">
            {lanes.map((lane) => {
              const total = lane.submitted + lane.skipped + lane.failed;
              return (
                <li key={lane.lane}>
                  <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                    <span>{lane.label}</span>
                    <span className="tabular muted">
                      {lane.submitted} submitted · {formatLatency(lane.median_latency_min)}
                    </span>
                  </div>
                  <div className="bar-track" aria-hidden="true">
                    <div className="flex h-full">
                      <span
                        className="block h-full bg-[var(--charcoal)]"
                        style={{ width: `${(lane.submitted / laneMax) * 100}%` }}
                      />
                      <span
                        className="block h-full bg-[var(--ink-muted)]"
                        style={{ width: `${(lane.skipped / laneMax) * 100}%` }}
                      />
                      <span
                        className="block h-full bg-[var(--hairline)]"
                        style={{ width: `${(lane.failed / laneMax) * 100}%` }}
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-sm muted tabular">
                    {total} events · {lane.skipped} skipped · {lane.failed} failed
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm muted">No lane activity in this window.</p>
        )}
      </div>

      <div>
        <p className="section-copy">Detect → submit latency</p>
        <ul className="mt-3 grid gap-3">
          {latency.map((bucket) => (
            <li key={bucket.id}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span>{bucket.label}</span>
                <span className="tabular muted">{bucket.count}</span>
              </div>
              <div className="bar-track" aria-hidden="true">
                <div className="bar-fill" style={{ width: `${(bucket.count / latencyMax) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </div>

      {reasons.length ? (
        <div>
          <p className="section-copy">Skip and block reasons</p>
          <ul className="mt-3 grid gap-3">
            {reasons.map((item) => (
              <li key={item.reason}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span>{item.reason}</span>
                  <span className="tabular muted">{item.count}</span>
                </div>
                <div className="bar-track" aria-hidden="true">
                  <div
                    className="h-full bg-[var(--ink-muted)]"
                    style={{ width: `${(item.count / reasonMax) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
