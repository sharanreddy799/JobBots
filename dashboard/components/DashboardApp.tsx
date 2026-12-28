"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { MetricsError, MetricsSnapshot, RecentJob } from "@/lib/types";

type Filter = "all" | "today" | "submitted" | "skipped" | "failed";

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "today", label: "Today" },
  { id: "submitted", label: "Submitted" },
  { id: "skipped", label: "Skipped" },
  { id: "failed", label: "Failed / Blocked" },
];

const REFRESH_MS = 60_000;

function statusTone(status: string): string {
  if (status === "submitted") return "bg-[var(--accent-soft)] text-[var(--accent)]";
  if (status === "skipped") return "bg-[var(--warn-soft)] text-[var(--warn)]";
  if (status === "failed" || status === "held") return "bg-[var(--danger-soft)] text-[var(--danger)]";
  return "bg-[var(--info-soft)] text-[var(--info)]";
}

function formatLatency(value: number): string {
  if (value < 0) return "—";
  if (value < 60) return `${value.toFixed(1)} min`;
  return `${(value / 60).toFixed(1)} hr`;
}

function matchesSearch(job: RecentJob, query: string): boolean {
  if (!query) return true;
  const haystack = [job.company, job.title, job.ats, job.reason, job.location, job.status]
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
  const [filter, setFilter] = useState<Filter>("all");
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
      if (filter === "today" && !job.is_today) return false;
      if (filter === "submitted" && job.status !== "submitted") return false;
      if (filter === "skipped" && job.status !== "skipped") return false;
      if (filter === "failed" && job.status !== "failed" && job.status !== "held") return false;
      return matchesSearch(job, needle);
    });
  }, [data, filter, query]);

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <header className="flex flex-col gap-4 rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-4 shadow-[var(--shadow)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--muted)]">JobBots</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Live metrics</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {data ? `Updated at ${data.updated_at_pt}` : "Waiting for the first snapshot"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 rounded-full border border-[var(--card-border)] px-3 py-2 text-sm">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(event) => setAutoRefresh(event.target.checked)}
            />
            Auto-refresh 60s
          </label>
          <button
            type="button"
            onClick={() => void load(true)}
            className="rounded-full bg-[var(--foreground)] px-4 py-2 text-sm font-medium text-[var(--background)] disabled:opacity-60"
            disabled={refreshing}
          >
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </header>

      {error ? (
        <section className="rounded-3xl border border-[var(--danger)] bg-[var(--danger-soft)] p-5 text-[var(--danger)]">
          <h2 className="text-lg font-semibold">
            {error.code === "missing_key" ? "Supabase key missing" : "Could not load live metrics"}
          </h2>
          <p className="mt-2 text-sm leading-6">{error.error}</p>
          {error.code === "missing_key" ? (
            <p className="mt-2 text-sm leading-6">
              Add <code>SUPABASE_API_KEY</code> to the server environment (and optionally <code>SUPABASE_URL</code>),
              then refresh. The key stays on the server and is never sent to the browser.
            </p>
          ) : null}
        </section>
      ) : null}

      {loading && !data ? (
        <p className="px-1 text-sm text-[var(--muted)]">Loading live metrics…</p>
      ) : null}

      {data ? (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <KpiCard label="Submitted Today (PT)" value={String(data.kpis.submitted_today)} tone="accent" />
            <KpiCard label="Skipped Today" value={String(data.kpis.skipped_today)} tone="warn" />
            <KpiCard label="Failed Today" value={String(data.kpis.failed_today)} tone="danger" />
            <KpiCard label="Submitted Last 7 Days" value={String(data.kpis.submitted_7d)} tone="info" />
            <KpiCard
              label="Median Detect → Submit"
              value={formatLatency(data.kpis.median_latency_min)}
              tone="accent"
            />
            <KpiCard label="Open Attention Items" value={String(data.kpis.open_attention_count)} tone="warn" />
          </section>

          <section className="grid gap-4 lg:grid-cols-5">
            <article className="rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-4 shadow-[var(--shadow)] lg:col-span-3">
              <h2 className="text-base font-semibold">14-day daily volume</h2>
              <p className="mt-1 text-sm text-[var(--muted)]">Submitted, skipped, and failed by PT day.</p>
              <DailyChart daily={data.daily} />
            </article>
            <article className="rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-4 shadow-[var(--shadow)] lg:col-span-2">
              <h2 className="text-base font-semibold">Skip / block reasons</h2>
              <p className="mt-1 text-sm text-[var(--muted)]">Grouped from skipped and failed roles in the last 14 days.</p>
              <ReasonChart reasons={data.skip_reasons} />
            </article>
          </section>

          {data.attention_items.length ? (
            <section className="rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-4 shadow-[var(--shadow)]">
              <h2 className="text-base font-semibold">Open attention items</h2>
              <ul className="mt-3 grid gap-3">
                {data.attention_items.map((item) => (
                  <li key={item.id} className="rounded-2xl border border-[var(--card-border)] p-3">
                    <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                      <p className="font-medium">{item.title}</p>
                      <p className="text-xs text-[var(--muted)]">{item.created_pt}</p>
                    </div>
                    <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{item.summary}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-4 shadow-[var(--shadow)]">
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="text-base font-semibold">Recent jobs</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">Search by company, title, ATS, or reason.</p>
              </div>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search company, title, ATS, reason…"
                aria-label="Search recent jobs"
                className="w-full rounded-2xl border border-[var(--card-border)] bg-transparent px-3 py-2 text-sm outline-none"
              />
              <div className="flex flex-wrap gap-2">
                {FILTERS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilter(item.id)}
                    className={`rounded-full px-3 py-1.5 text-sm ${
                      filter === item.id
                        ? "bg-[var(--foreground)] text-[var(--background)]"
                        : "border border-[var(--card-border)]"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead className="text-xs uppercase tracking-wide text-[var(--muted)]">
                  <tr>
                    <th className="pb-2 pr-3 font-medium">Role</th>
                    <th className="pb-2 pr-3 font-medium">Status</th>
                    <th className="pb-2 pr-3 font-medium">ATS</th>
                    <th className="pb-2 pr-3 font-medium">Detected</th>
                    <th className="pb-2 pr-3 font-medium">Submitted</th>
                    <th className="pb-2 pr-3 font-medium">Latency</th>
                    <th className="pb-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job, index) => (
                    <tr key={`${job.company}-${job.title}-${index}`} className="border-t border-[var(--card-border)] align-top">
                      <td className="py-3 pr-3">
                        <JobTitle job={job} />
                      </td>
                      <td className="py-3 pr-3">
                        <StatusBadge status={job.status} />
                      </td>
                      <td className="py-3 pr-3 text-[var(--muted)]">{job.ats || "—"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap text-[var(--muted)]">{job.detected_pt || "—"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap text-[var(--muted)]">{job.submitted_pt || "—"}</td>
                      <td className="py-3 pr-3 whitespace-nowrap">{formatLatency(job.latency_min)}</td>
                      <td className="py-3 text-[var(--muted)]">{job.reason || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="mt-4 grid gap-3 md:hidden">
              {jobs.map((job, index) => (
                <li key={`${job.company}-${job.title}-${index}`} className="rounded-2xl border border-[var(--card-border)] p-3">
                  <div className="flex items-start justify-between gap-3">
                    <JobTitle job={job} />
                    <StatusBadge status={job.status} />
                  </div>
                  <p className="mt-2 text-xs text-[var(--muted)]">
                    {job.ats || "ATS n/a"} · Detected {job.detected_pt || "—"}
                    {job.submitted_pt ? ` · Submitted ${job.submitted_pt}` : ""}
                    {job.latency_min >= 0 ? ` · ${formatLatency(job.latency_min)}` : ""}
                  </p>
                  {job.reason ? <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{job.reason}</p> : null}
                </li>
              ))}
            </ul>

            {!jobs.length ? <p className="mt-4 text-sm text-[var(--muted)]">No jobs match this filter.</p> : null}
          </section>
        </>
      ) : null}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "accent" | "warn" | "danger" | "info";
}) {
  const tones = {
    accent: "text-[var(--accent)]",
    warn: "text-[var(--warn)]",
    danger: "text-[var(--danger)]",
    info: "text-[var(--info)]",
  };
  return (
    <article className="rounded-3xl border border-[var(--card-border)] bg-[var(--card)] p-4 shadow-[var(--shadow)]">
      <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted)]">{label}</p>
      <p className={`mt-2 text-2xl font-semibold sm:text-3xl ${tones[tone]}`}>{value}</p>
    </article>
  );
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize ${statusTone(status)}`}>
      {status || "unknown"}
    </span>
  );
}

function JobTitle({ job }: { job: RecentJob }) {
  const title = (
    <>
      <span className="block font-medium">{job.company || "Unknown company"}</span>
      <span className="block text-[var(--muted)]">{job.title || "Untitled role"}</span>
    </>
  );
  if (!job.url) return <div>{title}</div>;
  return (
    <a href={job.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
      {title}
    </a>
  );
}

function DailyChart({ daily }: { daily: MetricsSnapshot["daily"] }) {
  const max = Math.max(1, ...daily.map((day) => day.submitted + day.skipped + day.failed));
  return (
    <div className="mt-4">
      <div className="flex h-48 items-end gap-1 sm:gap-2">
        {daily.map((day) => {
          const total = day.submitted + day.skipped + day.failed;
          return (
            <div key={day.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <div className="flex h-40 w-full items-end justify-center">
                <div
                  className="flex w-full max-w-6 flex-col-reverse overflow-hidden rounded-t-md"
                  style={{ height: `${(total / max) * 100}%` }}
                  title={`${day.label}: ${day.submitted} submitted, ${day.skipped} skipped, ${day.failed} failed`}
                >
                  <span className="block bg-[var(--accent)]" style={{ flexGrow: day.submitted || 0 }} />
                  <span className="block bg-[var(--warn)]" style={{ flexGrow: day.skipped || 0 }} />
                  <span className="block bg-[var(--danger)]" style={{ flexGrow: day.failed || 0 }} />
                </div>
              </div>
              <span className="hidden text-[10px] text-[var(--muted)] sm:block">{day.label.replace(" ", "\u00a0")}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-[var(--muted)]">
        <Legend swatch="var(--accent)" label="Submitted" />
        <Legend swatch="var(--warn)" label="Skipped" />
        <Legend swatch="var(--danger)" label="Failed" />
      </div>
    </div>
  );
}

function ReasonChart({ reasons }: { reasons: MetricsSnapshot["skip_reasons"] }) {
  const max = Math.max(1, ...reasons.map((item) => item.count));
  if (!reasons.length) {
    return <p className="mt-6 text-sm text-[var(--muted)]">No skipped or failed roles in this window.</p>;
  }
  return (
    <ul className="mt-4 grid gap-3">
      {reasons.map((item) => (
        <li key={item.reason}>
          <div className="mb-1 flex items-center justify-between gap-3 text-sm">
            <span>{item.reason}</span>
            <span className="text-[var(--muted)]">{item.count}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--card-border)]">
            <div
              className="h-full rounded-full bg-[var(--info)]"
              style={{ width: `${(item.count / max) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Legend({ swatch, label }: { swatch: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 rounded-sm" style={{ background: swatch }} />
      {label}
    </span>
  );
}
