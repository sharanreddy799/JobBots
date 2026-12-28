import type { AttentionRow, JobRow } from "./types";
import { windowStartUtcIso } from "./metrics";

const JOB_COLUMNS =
  "fingerprint,company,title,status,ats,location,detected_at,applied_at,updated_at,posted_at,owner,notes,apply_url";
const ATTENTION_COLUMNS =
  "id,kind,company,summary,question,status,needs_sai,source,resume_state,updated_at";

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

export async function fetchDashboardRows(now: Date = new Date()): Promise<{
  jobs: JobRow[];
  attention: AttentionRow[];
}> {
  const key = supabaseApiKey();
  if (!key) {
    throw new Error("SUPABASE_API_KEY not set");
  }
  const since = encodeURIComponent(windowStartUtcIso(now));
  const [jobs, attention] = await Promise.all([
    fetchAll<JobRow>(
      `/jobs?select=${JOB_COLUMNS}&or=(detected_at.gte.${since},updated_at.gte.${since},applied_at.gte.${since})&order=updated_at.desc`,
      key,
    ),
    fetchAll<AttentionRow>(
      `/attention_items?select=${ATTENTION_COLUMNS}&needs_sai=eq.true&status=eq.open&order=updated_at.desc`,
      key,
    ),
  ]);
  return { jobs, attention };
}
