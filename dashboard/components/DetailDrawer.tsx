"use client";

import { useEffect } from "react";
import { laneLabel } from "@/lib/metrics";
import type { AttentionItem, RecentJob } from "@/lib/types";

export type InspectTarget =
  | { kind: "job"; job: RecentJob }
  | { kind: "attention"; item: AttentionItem };

function formatLatency(value: number): string {
  if (value < 0) return "—";
  if (value < 60) return `${value.toFixed(1)} min`;
  return `${(value / 60).toFixed(1)} hr`;
}

export function DetailDrawer({
  target,
  onClose,
}: {
  target: InspectTarget;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <button type="button" className="drawer-scrim" aria-label="Close details" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Detail inspector">
        <div className="flex items-start justify-between gap-3">
          <h2>{target.kind === "job" ? target.job.company || "Unknown company" : target.item.title}</h2>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        {target.kind === "job" ? (
          <dl>
            <div>
              <dt>Role</dt>
              <dd>{target.job.title || "Untitled role"}</dd>
            </div>
            <div>
              <dt>Lane</dt>
              <dd>{laneLabel(target.job.lane)}</dd>
            </div>
            <div>
              <dt>Status / ATS</dt>
              <dd>
                {target.job.status || "unknown"}
                {target.job.ats ? ` · ${target.job.ats}` : ""}
              </dd>
            </div>
            <div>
              <dt>Post → apply</dt>
              <dd className="tabular">
                {formatLatency(target.job.post_to_apply_min ?? -1)}
                {target.job.posted_precision === "day"
                  ? " · date-only post"
                  : target.job.posted_precision === "exact"
                    ? " · exact post"
                    : ""}
                {target.job.latency_source === "detect" ? " · Detect → apply fallback" : ""}
              </dd>
            </div>
            <div>
              <dt>Detect → apply</dt>
              <dd className="tabular">{formatLatency(target.job.detect_to_apply_min ?? -1)}</dd>
            </div>
            <div>
              <dt>Posted</dt>
              <dd className="tabular">{target.job.posted_pt || "—"}</dd>
            </div>
            <div>
              <dt>Detected</dt>
              <dd className="tabular">{target.job.detected_pt || "—"}</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd className="tabular">{target.job.submitted_pt || "—"}</dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd className="tabular">{target.job.updated_pt || "—"}</dd>
            </div>
            <div>
              <dt>Notes</dt>
              <dd>{target.job.reason || "—"}</dd>
            </div>
            {target.job.url ? (
              <div>
                <dt>Posting</dt>
                <dd>
                  <a href={target.job.url} target="_blank" rel="noreferrer" style={{ color: "var(--primary-hover)" }}>
                    Open job
                  </a>
                </dd>
              </div>
            ) : null}
          </dl>
        ) : (
          <dl>
            {target.item.role ? (
              <div>
                <dt>Role</dt>
                <dd>{target.item.role}</dd>
              </div>
            ) : null}
            <div>
              <dt>Needed</dt>
              <dd>{target.item.summary || "—"}</dd>
            </div>
            {target.item.due ? (
              <div>
                <dt>Due</dt>
                <dd className="tabular">{target.item.due}</dd>
              </div>
            ) : null}
            <div>
              <dt>Updated</dt>
              <dd className="tabular">{target.item.created_pt || "—"}</dd>
            </div>
            {target.item.url ? (
              <div>
                <dt>Posting</dt>
                <dd>
                  <a href={target.item.url} target="_blank" rel="noreferrer" style={{ color: "var(--primary-hover)" }}>
                    Open job
                  </a>
                </dd>
              </div>
            ) : null}
            <div>
              <dt>Answer</dt>
              <dd>
                <a href={`/needs?id=${encodeURIComponent(target.item.id)}`} style={{ color: "var(--primary-hover)" }}>
                  Open needs
                </a>
              </dd>
            </div>
          </dl>
        )}
      </aside>
    </>
  );
}
