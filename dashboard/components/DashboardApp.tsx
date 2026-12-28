"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DailyVolumeChart } from "@/components/DailyVolumeChart";
import { LaneLatencyPanel } from "@/components/LaneLatencyPanel";
import { laneLabel } from "@/lib/metrics";
import type { MetricsError, MetricsSnapshot, RecentJob } from "@/lib/types";

type StatusFilter = "all" | "today" | "submitted" | "skipped" | "failed";
type LaneFilter = "all" | "tsenta" | "applyengine" | "unassigned";

const STATUS_FILTERS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "today", label: "Today" },
  { id: "submitted", label: "Submitted" },
  { id: "skipped", label: "Skipped" },
  { id: "failed", label: "Failed / held" },
];

const LANE_FILTERS: Array<{ id: LaneFilter; label: string }> = [
  { id: "all", label: "All lanes" },
  { id: "tsenta", label: "Tsenta" },
  { id: "applyengine", label: "ApplyEngine" },
  { id: "unassigned", label: "Unassigned" },
];

const REFRESH_MS = 60_000;

function formatLatency(value: number): string {
  if (value < 0) return "—";
  if (value < 60) return `${value.toFixed(1)} min`;
  return `${(value / 60).toFixed(1)} hr`;
}

function matchesSearch(job: RecentJob, query: string): boolean {
  if (!query) return true;
  const haystack = [job.company, job.title, job.ats, job.reason, job.location, job.status, job.lane]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export function DashboardApp() {
  const [data, setData] = useState<MetricsSnapshot | null>(null);
  const [error, setError] = useState<MetricsError | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [laneFilter, setLaneFilter] = useState<LaneFilter>("all");
  const [query, setQuery] = useState("");

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const response = await fetch("/api/metrics", { cache: "no-store" });
      const payload = (await response.json()) as MetricsSnapshot | MetricsError;
      if (!response.ok || "error" in payload) {
        const err = payload as MetricsError;
        setError({
          error: err.error || "Could not load metrics.",
          code: err.code || "unknown",
        });
        return;
      }
      setData(payload);
      setError(null);
    } catch {
      setError({ error: "Network error while loading metrics.", code: "unknown" });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void load();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  const jobs = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data?.recent_jobs ?? []).filter((job) => {
      if (statusFilter === "today" && !job.is_today) return false;
      if (statusFilter === "submitted" && job.status !== "submitted") return false;
      if (statusFilter === "skipped" && job.status !== "skipped") return false;
      if (statusFilter === "failed" && job.status !== "failed" && job.status !== "held") return false;
      if (laneFilter !== "all" && job.lane !== laneFilter) return false;
      return matchesSearch(job, needle);
    });
  }, [data, laneFilter, query, statusFilter]);

  const lanes = data?.lanes ?? [];
  const latency = data?.latency_buckets ?? [];

  return (
    <div className="app-frame">
      <div className="announce">
        <div className="shell announce-inner">
          <span>JobBots operations ledger</span>
          <span className="announce-muted tabular">
            {data?.source === "fixture" ? "Preview fixture · Pacific Time" : "Live · Pacific Time"}
          </span>
        </div>
      </div>

      <header className="topbar">
        <div className="shell topbar-inner">
          <div className="flex items-center gap-3">
            <span className="live-dot" aria-hidden="true" />
            <span className="wordmark">JobBots</span>
            <span className="muted text-sm">
              {data ? "Snapshot current" : loading ? "Loading snapshot" : "Snapshot unavailable"}
            </span>
          </div>
          <div className="topbar-meta">
            <p className="muted tabular m-0 text-sm">
              {data ? data.updated_at_pt : "Waiting for the first snapshot"}
            </p>
            <button
              type="button"
              className="btn-soft"
              aria-pressed={autoRefresh}
              onClick={() => setAutoRefresh((value) => !value)}
            >
              {autoRefresh ? "Auto 60s on" : "Auto 60s off"}
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => void load(true)}
              disabled={refreshing}
            >
              {refreshing ? "Refreshing" : "Refresh"}
            </button>
          </div>
        </div>
      </header>

      <main className="shell page">
        <h1 className="hero-title">
          Application activity. <span className="hero-muted">Counted in Pacific Time.</span>
        </h1>
        <p className="hero-lead">
          Submitted, skipped, and failed roles across the Tsenta and ApplyEngine lanes, with open
          items that still need a decision.
        </p>

        {error ? (
          <section className="error-panel">
            <h2 className="section-title">
              {error.code === "missing_key" ? "Supabase key missing" : "Could not load live metrics"}
            </h2>
            <p className="mt-2 text-sm leading-6 muted">{error.error}</p>
            {error.code === "missing_key" ? (
              <p className="mt-2 text-sm leading-6 muted">
                Add SUPABASE_API_KEY to the server environment, then refresh. The key stays on the
                server and is never sent to the browser.
              </p>
            ) : null}
          </section>
        ) : null}

        {loading && !data ? <p className="mt-8 text-sm muted">Loading live metrics…</p> : null}

        {data ? (
          <>
            <section className="kpi-ledger" aria-label="Key metrics">
              <Kpi
                label="Submitted today"
                value={String(data.kpis.submitted_today)}
                note={data.today_date_pt}
              />
              <Kpi label="Skipped today" value={String(data.kpis.skipped_today)} note="PT calendar day" />
              <Kpi label="Failed today" value={String(data.kpis.failed_today)} note="PT calendar day" />
              <Kpi label="Submitted 7 days" value={String(data.kpis.submitted_7d)} note="Rolling PT window" />
              <Kpi
                label="Median detect to submit"
                value={formatLatency(data.kpis.median_latency_min)}
                note="Last 14 PT days"
              />
              <Kpi
                label="Open attention"
                value={String(data.kpis.open_attention_count)}
                note="Needs a decision"
              />
            </section>

            <section className="section chart-grid">
              <article className="panel">
                <div className="section-head">
                  <h2 className="section-title">14-day daily volume</h2>
                  <p className="section-copy">Submitted, skipped, and failed by PT day.</p>
                </div>
                <DailyVolumeChart daily={data.daily} />
              </article>
              <article className="panel">
                <div className="section-head">
                  <h2 className="section-title">Lane and latency</h2>
                  <p className="section-copy">Throughput by owner, then detect-to-submit spread.</p>
                </div>
                <LaneLatencyPanel lanes={lanes} latency={latency} reasons={data.skip_reasons} />
              </article>
            </section>

            <section className="section">
              <div className="section-head">
                <h2 className="section-title">Open attention items</h2>
                <p className="section-copy tabular">{data.attention_items.length} open</p>
              </div>
              {data.attention_items.length ? (
                <ul className="attention-list">
                  {data.attention_items.map((item) => (
                    <li key={item.id} className="attention-item">
                      <div>
                        <p className="m-0">{item.title}</p>
                        <p className="mt-1 mb-0 text-sm leading-6 muted">{item.summary}</p>
                      </div>
                      <p className="m-0 text-sm muted tabular">{item.created_pt}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm muted">No open attention items.</p>
              )}
            </section>

            <section className="section">
              <div className="section-head">
                <h2 className="section-title">Recent applications</h2>
                <p className="section-copy tabular">
                  {jobs.length} of {data.recent_jobs.length} shown
                </p>
              </div>
              <div className="ledger-toolbar">
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search company, title, ATS, lane, or reason"
                  aria-label="Search recent applications"
                  className="search"
                />
                <div className="filter-row" role="group" aria-label="Filter by status">
                  {STATUS_FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="btn-soft"
                      aria-pressed={statusFilter === item.id}
                      onClick={() => setStatusFilter(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <div className="filter-row" role="group" aria-label="Filter by lane">
                  {LANE_FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="btn-soft"
                      aria-pressed={laneFilter === item.id}
                      onClick={() => setLaneFilter(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="table-wrap">
                <table className="ledger">
                  <thead>
                    <tr>
                      <th>Role</th>
                      <th>Lane</th>
                      <th>Status</th>
                      <th>ATS</th>
                      <th>Detected</th>
                      <th>Submitted</th>
                      <th>Latency</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job, index) => (
                      <tr key={`${job.company}-${job.title}-${index}`}>
                        <td>
                          <JobTitle job={job} />
                        </td>
                        <td className="muted">{laneLabel(job.lane)}</td>
                        <td>
                          <span className="status-line" data-status={job.status}>
                            {job.status || "unknown"}
                          </span>
                        </td>
                        <td className="muted">{job.ats || "—"}</td>
                        <td className="muted tabular whitespace-nowrap">{job.detected_pt || "—"}</td>
                        <td className="muted tabular whitespace-nowrap">{job.submitted_pt || "—"}</td>
                        <td className="tabular whitespace-nowrap">{formatLatency(job.latency_min)}</td>
                        <td className="muted">{job.reason || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="mobile-list">
                {jobs.map((job, index) => (
                  <li key={`${job.company}-${job.title}-${index}`} className="mobile-row">
                    <div className="flex items-start justify-between gap-3">
                      <JobTitle job={job} />
                      <span className="status-line text-sm" data-status={job.status}>
                        {job.status || "unknown"}
                      </span>
                    </div>
                    <p className="mt-2 mb-0 text-sm muted tabular">
                      {laneLabel(job.lane)} · {job.ats || "ATS n/a"} · Detected {job.detected_pt || "—"}
                      {job.submitted_pt ? ` · Submitted ${job.submitted_pt}` : ""}
                      {job.latency_min >= 0 ? ` · ${formatLatency(job.latency_min)}` : ""}
                    </p>
                    {job.reason ? <p className="mt-2 mb-0 text-sm leading-6 muted">{job.reason}</p> : null}
                  </li>
                ))}
              </ul>

              {!jobs.length ? <p className="mt-4 text-sm muted">No applications match this filter.</p> : null}
            </section>
          </>
        ) : null}
      </main>

      <footer className="footer">
        <div className="shell">
          <p className="m-0">JobBots</p>
          <p className="footer-copy mt-2">
            Metrics are assembled on the server. The Supabase key never reaches the browser.
          </p>
        </div>
      </footer>
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <article className="kpi-cell">
      <p className="kpi-label">{label}</p>
      <p className="kpi-value tabular">{value}</p>
      <p className="kpi-note">{note}</p>
    </article>
  );
}

function JobTitle({ job }: { job: RecentJob }) {
  const title = (
    <>
      <span className="block">{job.company || "Unknown company"}</span>
      <span className="mt-0.5 block text-sm muted">{job.title || "Untitled role"}</span>
    </>
  );
  if (!job.url) return <div>{title}</div>;
  return (
    <a href={job.url} target="_blank" rel="noreferrer">
      {title}
    </a>
  );
}
