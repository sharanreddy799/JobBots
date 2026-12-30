"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DailyVolumeChart } from "@/components/DailyVolumeChart";
import { DetailDrawer, type InspectTarget } from "@/components/DetailDrawer";
import { EarlySignalRadar } from "@/components/EarlySignalRadar";
import { MixBars } from "@/components/MixBars";
import { filterScopeHint, laneLabel, rangeDisplayLabel, submittedKpiDisplay } from "@/lib/metrics";
import type { MetricsError, MetricsRange, MetricsSnapshot, RecentJob } from "@/lib/types";

const RANGES: MetricsRange[] = ["7d", "14d", "30d", "90d", "all"];
const STATUSES = [
  { id: "all", label: "All" },
  { id: "today", label: "Today" },
  { id: "submitted", label: "Submitted" },
  { id: "skipped", label: "Skipped" },
  { id: "failed", label: "Failed" },
];
const LANES = [
  { id: "all", label: "All lanes" },
  { id: "tsenta", label: "Tsenta" },
  { id: "applyengine", label: "ApplyEngine" },
  { id: "unassigned", label: "Unassigned" },
];
const REFRESH_MS = 60_000;
const PAGE_SIZE = 12;

function formatLatency(value: number): string {
  if (value < 0) return "—";
  if (value < 60) return `${value.toFixed(1)}m`;
  return `${(value / 60).toFixed(1)}h`;
}

export function DashboardApp() {
  const [data, setData] = useState<MetricsSnapshot | null>(null);
  const [error, setError] = useState<MetricsError | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rangeLoading, setRangeLoading] = useState(false);
  const [range, setRange] = useState<MetricsRange>("14d");
  const [status, setStatus] = useState("all");
  const [lane, setLane] = useState("all");
  const [ats, setAts] = useState("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState<"applications" | "attention">("applications");
  const [inspect, setInspect] = useState<InspectTarget | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const loadSeq = useRef(0);

  const load = useCallback(
    async (manual = false) => {
      const seq = ++loadSeq.current;
      if (manual) setRefreshing(true);
      const params = new URLSearchParams({
        range,
        page: String(page),
        pageSize: String(PAGE_SIZE),
        status,
        lane,
        ats,
        q: query,
      });
      if (manual) params.set("refresh", "1");
      try {
        const response = await fetch(`/api/metrics?${params.toString()}`, {
          cache: manual ? "no-store" : "default",
        });
        const payload = (await response.json()) as MetricsSnapshot | MetricsError;
        if (seq !== loadSeq.current) return;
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
        if (seq !== loadSeq.current) return;
        setError({ error: "Network error while loading metrics.", code: "unknown" });
      } finally {
        if (seq === loadSeq.current) {
          setLoading(false);
          setRefreshing(false);
          setRangeLoading(false);
        }
      }
    },
    [ats, lane, page, query, range, status],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const id = window.setInterval(() => {
      void load();
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [load]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "/" && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const jobs = data?.recent_jobs ?? [];
  const feed = data?.feed ?? { page: 1, page_size: PAGE_SIZE, total: 0, total_pages: 1 };
  const atsOptions = data?.ats_options ?? [];
  const scopeHint = filterScopeHint({ lane, ats, q: query });
  const submittedKpi = data ? submittedKpiDisplay(data, { range, lane, ats, q: query }) : null;
  const rangeLabel = data ? rangeDisplayLabel(data.range) : rangeDisplayLabel(range);

  const laneItems = useMemo(
    () =>
      (data?.lanes ?? []).map((item) => ({
        id: item.lane,
        label: item.label,
        value: item.submitted + item.skipped + item.failed,
        detail: `${item.submitted} submitted · ${item.skipped} skipped · ${item.failed} failed · median post → apply ${formatLatency(item.median_latency_min)}`,
      })),
    [data],
  );
  const latencyItems = useMemo(
    () =>
      (data?.latency_buckets ?? []).map((item) => ({
        id: item.id,
        label: item.label,
        value: item.count,
        detail: `${item.count} submissions`,
      })),
    [data],
  );

  return (
    <div className="cockpit lg:h-dvh lg:overflow-hidden flex flex-col">
      <header className="header">
        <div className="brand">
          <span>JobBots</span>
        </div>
        <EarlySignalRadar signal={data?.early_signal ?? null} />
        <span className="header-status tabular" role={rangeLoading ? "status" : undefined}>
          {rangeLoading ? (
            <>
              <span className="range-spinner" aria-hidden="true" />
              Loading {rangeDisplayLabel(range)}
            </>
          ) : data ? (
            data.updated_at_pt
          ) : loading ? (
            "Loading"
          ) : (
            "Snapshot unavailable"
          )}
        </span>
        <select
          className="search"
          style={{ width: 84, marginLeft: 0 }}
          value={range}
          aria-label="Date range"
          aria-busy={rangeLoading}
          onChange={(event) => {
            const next = event.target.value as MetricsRange;
            if (next === range) return;
            setRangeLoading(true);
            setRange(next);
            setPage(1);
          }}
        >
          {RANGES.map((item) => (
            <option key={item} value={item}>
              {item === "all" ? "All" : item}
            </option>
          ))}
        </select>
        <input
          ref={searchRef}
          className="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder="Search  /"
          aria-label="Search applications"
        />
        <button type="button" className="btn-primary" onClick={() => void load(true)} disabled={refreshing}>
          {refreshing ? "Refreshing" : "Refresh"}
        </button>
      </header>

      {error ? (
        <section className="error-banner">
          <strong>{error.code === "missing_key" ? "Supabase key missing" : "Could not load metrics"}</strong>
          <p style={{ margin: "6px 0 0" }}>{error.error}</p>
        </section>
      ) : null}

      {data ? (
        <div className="dashboard-body" data-loading={rangeLoading ? "true" : "false"} aria-busy={rangeLoading}>
          <section className="kpi-strip" aria-label="Key metrics">
            <Kpi
              label="Submitted today"
              value={String(data.kpis.submitted_today)}
              tip={[`${data.today_date_pt} PT · ${data.kpis.submitted_today} submitted`, scopeHint]
                .filter(Boolean)
                .join(" · ")}
            />
            <Kpi
              label="Skipped today"
              value={String(data.kpis.skipped_today)}
              tip={[`${data.kpis.skipped_today} skipped on ${data.today_date_pt}`, scopeHint]
                .filter(Boolean)
                .join(" · ")}
            />
            <Kpi
              label="Failed today"
              value={String(data.kpis.failed_today)}
              tip={[`${data.kpis.failed_today} failed on ${data.today_date_pt}`, scopeHint]
                .filter(Boolean)
                .join(" · ")}
            />
            <Kpi
              label={submittedKpi?.label ?? `Submitted · ${rangeLabel}`}
              value={submittedKpi?.value ?? String(data.kpis.submitted_in_range)}
              tip={submittedKpi?.tip ?? `${data.kpis.submitted_in_range} submitted in ${rangeLabel}`}
            />
            <Kpi
              label="Median latency"
              value={formatLatency(data.kpis.median_latency_min)}
              tip={[
                `Post → apply ${formatLatency(data.kpis.median_latency_min)} · exact post ${formatLatency(data.kpis.median_exact_post_latency_min)} · Detect → apply ${formatLatency(data.kpis.median_detect_latency_min)} · ${rangeLabel}`,
                scopeHint,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
            <Link href="/needs" className="kpi-link">
              <Kpi
                label="Attention"
                value={String(data.kpis.open_attention_count)}
                tip={`${data.kpis.open_attention_count} open items need a decision`}
              />
            </Link>
          </section>

          <div className="workspace">
            <div className="left-col">
              <section className="pane chart-pane">
                <div className="pane-head">
                  <h2 className="pane-title">Volume · {data.range === "all" ? "All history" : data.range}</h2>
                  <span className="header-meta tabular">
                    Applied {data.applied_in_range} · Traction {data.traction_in_range}
                    {scopeHint ? ` · ${scopeHint}` : ""}
                  </span>
                </div>
                <DailyVolumeChart
                  daily={data.daily}
                  appliedInRange={data.applied_in_range}
                  tractionInRange={data.traction_in_range}
                />
              </section>
              <div className="split">
                <section className="pane">
                  <div className="pane-head">
                    <h2 className="pane-title">Lane mix</h2>
                    {scopeHint ? <span className="header-meta">{scopeHint}</span> : null}
                  </div>
                  <MixBars items={laneItems} />
                </section>
                <section className="pane">
                  <div className="pane-head">
                    <h2 className="pane-title">Post → apply</h2>
                    <span className="header-meta tabular">
                      {rangeLabel}
                      {scopeHint ? ` · ${scopeHint}` : ""}
                    </span>
                  </div>
                  <MixBars items={latencyItems} />
                </section>
              </div>
            </div>

            <section className="pane right-col">
              <div className="tabs" role="tablist">
                <button
                  type="button"
                  className="btn-ghost"
                  role="tab"
                  aria-selected={tab === "applications"}
                  onClick={() => setTab("applications")}
                >
                  Applications
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  role="tab"
                  aria-selected={tab === "attention"}
                  onClick={() => setTab("attention")}
                >
                  Attention {data.attention_items.length}
                </button>
                <Link href="/needs" className="btn-ghost">
                  Open needs
                </Link>
              </div>

              {tab === "applications" ? (
                <>
                  <div className="filters">
                    <select
                      className="search"
                      style={{ width: 120, marginLeft: 0, height: 28 }}
                      value={status}
                      aria-label="Filter by status"
                      onChange={(event) => {
                        setStatus(event.target.value);
                        setPage(1);
                      }}
                    >
                      {STATUSES.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                    <select
                      className="search"
                      style={{ width: 130, marginLeft: 0, height: 28 }}
                      value={lane}
                      aria-label="Filter by lane"
                      onChange={(event) => {
                        setLane(event.target.value);
                        setPage(1);
                      }}
                    >
                      {LANES.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                    <select
                      className="search"
                      style={{ width: 140, marginLeft: 0, height: 28 }}
                      value={ats}
                      aria-label="Filter by ATS"
                      onChange={(event) => {
                        setAts(event.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="all">All boards</option>
                      {atsOptions.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="list">
                    {jobs.map((job, index) => (
                      <JobRowButton
                        key={`${job.company}-${job.title}-${index}`}
                        job={job}
                        onOpen={() => setInspect({ kind: "job", job })}
                      />
                    ))}
                    {!jobs.length ? (
                      <p className="header-meta" style={{ padding: 12 }}>
                        No applications match these filters.
                      </p>
                    ) : null}
                  </div>
                  <div className="filters" style={{ justifyContent: "space-between" }}>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={feed.page <= 1}
                      onClick={() => setPage((value) => Math.max(1, value - 1))}
                    >
                      Prev
                    </button>
                    <span className="header-meta tabular">
                      {feed.page} / {feed.total_pages} · {feed.total}
                    </span>
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={feed.page >= feed.total_pages}
                      onClick={() => setPage((value) => value + 1)}
                    >
                      Next
                    </button>
                  </div>
                </>
              ) : (
                <div className="list">
                  {data.attention_items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="row"
                      title={item.summary}
                      onClick={() => setInspect({ kind: "attention", item })}
                    >
                      <span className="row-company">{item.title}</span>
                      <span className="row-role">{item.summary}</span>
                      <span className="row-meta tabular">{item.due || item.created_pt}</span>
                    </button>
                  ))}
                  {!data.attention_items.length ? (
                    <p className="header-meta" style={{ padding: 12 }}>
                      No open attention items.
                    </p>
                  ) : null}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : loading ? (
        <p className="header-meta" style={{ padding: 12 }}>
          Loading live metrics…
        </p>
      ) : null}

      {inspect ? <DetailDrawer target={inspect} onClose={() => setInspect(null)} /> : null}
    </div>
  );
}

function Kpi({ label, value, tip }: { label: string; value: string; tip: string }) {
  return (
    <article className="kpi" tabIndex={0}>
      <p className="kpi-label">{label}</p>
      <p className="kpi-value tabular">{value}</p>
      <div className="kpi-tip">{tip}</div>
    </article>
  );
}

function JobRowButton({ job, onOpen }: { job: RecentJob; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="row"
      title={`${job.company} · ${job.title} · ${laneLabel(job.lane)} · ${
        job.latency_source === "detect" ? "Detect → apply" : "Post → apply"
      } ${formatLatency(job.latency_min)} · Detect → apply ${formatLatency(job.detect_to_apply_min ?? -1)}${
        job.posted_precision === "day" ? " · date-only post" : job.posted_precision === "exact" ? " · exact post" : ""
      }`}
      onClick={onOpen}
    >
      <span className="row-company">{job.company || "Unknown"}</span>
      <span className="row-role">{job.title || "Untitled role"}</span>
      <span className="row-meta">
        <i className="status-dot" data-status={job.status} />
        {job.status || "unknown"}
      </span>
      <span className="row-meta tabular">
        {formatLatency(job.latency_min)}
        {job.latency_source === "detect" ? " det" : ""}
      </span>
    </button>
  );
}
