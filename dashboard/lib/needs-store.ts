import { fixtureDashboardRows } from "./fixture";
import {
  answerPatch,
  donePatch,
  openNeeds,
  skipPatch,
  type NeedAction,
  type NeedItem,
  type NeedJob,
  type NeedRow,
} from "./needs";
import { fetchAll, supabaseApiKey, supabasePatch } from "./supabase";

const NEED_COLUMNS =
  "id,kind,company,summary,question,status,needs_sai,source,resume_state,requires_human_words,job_ids,job_fingerprints,updated_at";
const JOB_COLUMNS = "fingerprint,job_id,status,notes,apply_url";

const fixtureClosed = new Set<string>();

function fixtureRows(): { rows: NeedRow[]; jobs: NeedJob[] } {
  const { jobs, attention } = fixtureDashboardRows(new Date());
  return {
    rows: attention.map((item) => ({ ...item, job_ids: [], job_fingerprints: [] })),
    jobs: jobs.map((job) => ({
      fingerprint: job.fingerprint,
      job_id: null,
      status: job.status,
      notes: job.notes,
      apply_url: job.apply_url,
    })),
  };
}

export function needsUseFixture(): boolean {
  return !supabaseApiKey() && process.env.NODE_ENV !== "production";
}

export async function listNeeds(): Promise<NeedItem[]> {
  if (needsUseFixture()) {
    const { rows, jobs } = fixtureRows();
    return openNeeds(
      rows.filter((row) => !fixtureClosed.has(row.id)),
      jobs,
    );
  }
  const key = supabaseApiKey();
  if (!key) throw new Error("SUPABASE_API_KEY not set");
  const [rows, jobs] = await Promise.all([
    fetchAll<NeedRow>(
      `/attention_items?select=${NEED_COLUMNS}&needs_sai=eq.true&status=eq.open&order=updated_at.desc`,
      key,
    ),
    fetchAll<NeedJob>(`/jobs?select=${JOB_COLUMNS}&status=eq.held&order=updated_at.desc`, key),
  ]);
  return openNeeds(rows, jobs);
}

export async function actOnNeed(id: string, action: NeedAction, answer: string): Promise<void> {
  const items = await listNeeds();
  const item = items.find((row) => row.id === id);
  if (!item) throw new Error("That need is no longer open.");

  if (needsUseFixture()) {
    if (action === "answer") answerPatch(answer);
    fixtureClosed.add(id);
    return;
  }

  const key = supabaseApiKey();
  if (!key) throw new Error("SUPABASE_API_KEY not set");
  const patch =
    action === "answer" ? answerPatch(answer) : action === "done" ? donePatch() : skipPatch();
  await supabasePatch(`/attention_items?id=eq.${encodeURIComponent(id)}`, key, patch);

  if (action === "skip") {
    const rows = await fetchAll<NeedRow>(
      `/attention_items?select=id,job_fingerprints&id=eq.${encodeURIComponent(id)}`,
      key,
    );
    const fingerprints = rows[0]?.job_fingerprints || [];
    for (const fingerprint of fingerprints) {
      const jobs = await fetchAll<NeedJob>(
        `/jobs?select=${JOB_COLUMNS}&fingerprint=eq.${encodeURIComponent(fingerprint)}&status=eq.held`,
        key,
      );
      const job = jobs[0];
      if (!job || (job.notes || "").toLowerCase().startsWith("backfill")) continue;
      await supabasePatch(
        `/jobs?fingerprint=eq.${encodeURIComponent(fingerprint)}&status=eq.held`,
        key,
        { status: "skipped" },
      );
    }
  }
}
