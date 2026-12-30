import type { AttentionRow, JobRow } from "./types";
import { DAYS, RANGE_DAYS, TRACTION_KINDS, parseRange, windowStartUtcIso } from "./metrics";
import type { MetricsRange } from "./types";

const JOB_COLUMNS =
  "fingerprint,job_id,company,title,status,ats,location,detected_at,applied_at,updated_at,posted_at,posted_at_precision,owner,notes,apply_url";
const ATTENTION_COLUMNS =
  "id,kind,company,summary,question,status,needs_sai,source,resume_state,updated_at,plain_ask,job_ids,job_fingerprints";

export function supabaseRestBase(): string {
  const raw = (process.env.SUPABASE_URL || "https://kbfncgvdhlehlqdjirif.supabase.co").replace(/\/$/, "");
  return raw.endsWith("/rest/v1") ? raw : `${raw}/rest/v1`;
}

export function supabaseApiKey(): string | null {
  const key = process.env.SUPABASE_API_KEY?.trim();
  return key ? key : null;
}

async function supabaseGet<T>(path: string, key: string): Promise<T> {
  const response = await fetch(`${supabaseRestBase()}${path}`, {
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Supabase HTTP ${response.status}: ${body.slice(0, 240)}`);
  }
  return (await response.json()) as T;
}

export async function supabasePatch(path: string, key: string, body: unknown): Promise<void> {
  const response = await fetch(`${supabaseRestBase()}${path}`, {
    method: "PATCH",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase HTTP ${response.status}: ${detail.slice(0, 240)}`);
  }
}

export async function fetchLimited<T>(path: string, key: string, limit: number): Promise<T[]> {
  return (await supabaseGet<T[]>(`${path}&limit=${limit}`, key)) || [];
}

export async function fetchAll<T>(path: string, key: string): Promise<T[]> {
  const out: T[] = [];
  let offset = 0;
  while (true) {
    const chunk = (await supabaseGet<T[]>(`${path}&limit=1000&offset=${offset}`, key)) || [];
    out.push(...chunk);
    if (chunk.length < 1000) return out;
    offset += 1000;
  }
}

function jobsPath(range: MetricsRange, now: Date): string {
  if (range === "all") {
    return `/jobs?select=${JOB_COLUMNS}&order=updated_at.desc`;
  }
  const days = RANGE_DAYS[range] ?? DAYS;
  const since = encodeURIComponent(windowStartUtcIso(now, days));
  return `/jobs?select=${JOB_COLUMNS}&or=(detected_at.gte.${since},updated_at.gte.${since},applied_at.gte.${since})&order=updated_at.desc`;
}

export function tractionAttentionPath(range: MetricsRange, now: Date): string {
  const kinds = TRACTION_KINDS.join(",");
  const base = `/attention_items?select=${ATTENTION_COLUMNS}&kind=in.(${kinds})&status=neq.dismissed&order=updated_at.desc`;
  if (range === "all") return base;
  const days = RANGE_DAYS[range] ?? DAYS;
  const since = encodeURIComponent(windowStartUtcIso(now, days));
  return `${base}&updated_at=gte.${since}`;
}

export async function fetchDashboardRows(
  now: Date = new Date(),
  range: MetricsRange = "14d",
): Promise<{
  jobs: JobRow[];
  attention: AttentionRow[];
}> {
  const key = supabaseApiKey();
  if (!key) {
    throw new Error("SUPABASE_API_KEY not set");
  }
  const parsed = parseRange(range);
  const [windowJobs, openJobs, openAttention, tractionAttention] = await Promise.all([
    fetchAll<JobRow>(jobsPath(parsed, now), key),
    fetchAll<JobRow>(
      `/jobs?select=${JOB_COLUMNS}&status=in.(new,claimed,held)&order=updated_at.desc`,
      key,
    ),
    fetchAll<AttentionRow>(
      `/attention_items?select=${ATTENTION_COLUMNS}&needs_sai=eq.true&status=eq.open&order=updated_at.desc`,
      key,
    ),
    fetchAll<AttentionRow>(tractionAttentionPath(parsed, now), key),
  ]);
  const byId = new Map<string, JobRow>();
  for (const job of [...windowJobs, ...openJobs]) {
    byId.set(job.fingerprint, job);
  }
  const attentionById = new Map<string, AttentionRow>();
  for (const item of [...openAttention, ...tractionAttention]) {
    if (item.id) attentionById.set(item.id, item);
  }
  const attention = [...attentionById.values()];
  const missingFingerprints = [
    ...new Set(attention.flatMap((item) => item.job_fingerprints || []).filter((fp) => fp && !byId.has(fp))),
  ];
  const missingJobIds = [
    ...new Set(
      attention
        .flatMap((item) => item.job_ids || [])
        .filter((id) => id && ![...byId.values()].some((job) => job.job_id === id || job.fingerprint === id)),
    ),
  ];
  if (missingFingerprints.length) {
    const extra = await fetchAll<JobRow>(
      `/jobs?select=${JOB_COLUMNS}&fingerprint=in.(${missingFingerprints.map((fp) => encodeURIComponent(fp)).join(",")})`,
      key,
    );
    for (const job of extra) byId.set(job.fingerprint, job);
  }
  if (missingJobIds.length) {
    const extra = await fetchAll<JobRow>(
      `/jobs?select=${JOB_COLUMNS}&job_id=in.(${missingJobIds.map((id) => encodeURIComponent(id)).join(",")})`,
      key,
    );
    for (const job of extra) byId.set(job.fingerprint, job);
  }
  return { jobs: [...byId.values()], attention };
}
