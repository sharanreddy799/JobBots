"use client";

import type { EarlySignal } from "@/lib/types";

export function EarlySignalRadar({ signal }: { signal: EarlySignal | null }) {
  const active = Boolean(signal?.active);
  const tip = signal
    ? `${signal.state === "searching" ? "Searching" : "Watching"} · last ${signal.last_signal_at_pt || "—"} · ${signal.recent_15m_count} in 15m · ${signal.active_count} open`
    : "Waiting for signal";

  return (
    <div className="relative flex items-center gap-2" title={tip}>
      <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="9" fill="none" stroke="#23252a" strokeWidth="1" />
        <circle cx="11" cy="11" r="5.5" fill="none" stroke="#34343a" strokeWidth="1" />
        {active ? (
          <>
            <circle cx="11" cy="11" r="9" fill="none" stroke="#5e6ad2" strokeWidth="1" opacity="0.7">
              <animate attributeName="r" values="4;9;4" dur="1.8s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.8;0.1;0.8" dur="1.8s" repeatCount="indefinite" />
            </circle>
            <path d="M11 11 L11 3" stroke="#828fff" strokeWidth="1.2" strokeLinecap="round">
              <animateTransform
                attributeName="transform"
                type="rotate"
                from="0 11 11"
                to="360 11 11"
                dur="2.4s"
                repeatCount="indefinite"
              />
            </path>
          </>
        ) : null}
        <circle cx="11" cy="11" r="1.8" fill={active ? "#5e6ad2" : "#8a8f98"} />
      </svg>
      <span className="header-meta">{active ? "Searching" : "Watching"}</span>
    </div>
  );
}
