import { fixtureDashboardRows } from "./fixture";
import {
  answerPatch,
  closedNeeds,
  donePatch,
  jobsToRehold,
  openNeeds,
  reopenPatch,
  skipPatch,
  type NeedAction,
  type NeedItem,
  type NeedJob,
  type NeedRow,
} from "./needs";
import { fetchAll, fetchLimited, supabaseApiKey, supabasePatch } from "./supabase";

const NEED_COLUMNS =
  "id,kind,company,summary,question,status,needs_sai,source,resume_state,requires_human_words,job_ids,job_fingerprints,plain_ask,updated_at";
const JOB_COLUMNS = "fingerprint,job_id,company,title,status,notes,apply_url";
const CLOSED_LIMIT = 40;

const fixtureClosed = new Map<string, NeedRow>();
const fixtureReopened = new Set<string>();

function fixtureRows(): { rows: NeedRow[]; jobs: NeedJob[] } {
  const { jobs, attention } = fixtureDashboardRows(new Date());
  return {
    rows: attention.map((item) => {
      const closed = fixtureClosed.get(item.id);
      if (closed) return closed;
      if (fixtureReopened.has(item.id)) return { ...item, status: "open", needs_sai: true };
      return item;
    }),
    jobs: jobs.map((job) => ({
      fingerprint: job.fingerprint,
      job_id: job.job_id ?? null,
      company: job.company,
      title: job.title,
      status: job.status,
      notes: job.notes,
      apply_url: job.apply_url,
    })),
  };
}

export function needsUseFixture(): boolean {
  return !supabaseApiKey() && process.env.NODE_ENV !== "production";
}

async function loadLinkedJobs(rows: NeedRow[], key: string): Promise<NeedJob[]> {
  const fingerprints = [...new Set(rows.flatMap((row) => row.job_fingerprints || []).filter(Boolean))];
  const jobIds = [...new Set(rows.flatMap((row) => row.job_ids || []).filter(Boolean))];
  const jobs: NeedJob[] = [];
  if (fingerprints.length) {
    jobs.push(
      ...(await fetchAll<NeedJob>(
        `/jobs?select=${JOB_COLUMNS}&fingerprint=in.(${fingerprints.map((fp) => encodeURIComponent(fp)).join(",")})`,
        key,
      )),
    );
  }
  if (jobIds.length) {
    jobs.push(
      ...(await fetchAll<NeedJob>(
        `/jobs?select=${JOB_COLUMNS}&job_id=in.(${jobIds.map((id) => encodeURIComponent(id)).join(",")})`,
        key,
      )),
    );
    const leftover = jobIds.filter((id) => !jobs.some((job) => job.job_id === id || job.fingerprint === id));
    if (leftover.length) {
      jobs.push(
        ...(await fetchAll<NeedJob>(
          `/jobs?select=${JOB_COLUMNS}&fingerprint=in.(${leftover.map((id) => encodeURIComponent(id)).join(",")})`,
          key,
        )),
      );
    }
  }
  const byFingerprint = new Map<string, NeedJob>();
  for (const job of jobs) byFingerprint.set(job.fingerprint, job);
  return [...byFingerprint.values()];
}

async function loadLive(): Promise<{ rows: NeedRow[]; jobs: NeedJob[]; closedRows: NeedRow[] }> {
  const key = supabaseApiKey();
  if (!key) throw new Error("SUPABASE_API_KEY not set");
  const [rows, closedRows] = await Promise.all([
    fetchAll<NeedRow>(
      `/attention_items?select=${NEED_COLUMNS}&needs_sai=eq.true&status=eq.open&order=updated_at.desc`,
      key,
    ),
    fetchLimited<NeedRow>(
      `/attention_items?select=${NEED_COLUMNS}&needs_sai=eq.false&status=in.(open,resolved,dismissed)&order=updated_at.desc`,
      key,
      CLOSED_LIMIT,
    ),
  ]);
  const jobs = await loadLinkedJobs([...rows, ...closedRows], key);
  return { rows, closedRows, jobs };
}

export async function listNeeds(): Promise<{ items: NeedItem[]; closed: NeedItem[] }> {
  if (needsUseFixture()) {
    const { rows, jobs } = fixtureRows();
    return { items: openNeeds(rows, jobs), closed: closedNeeds(rows, jobs) };
  }
  const { rows, closedRows, jobs } = await loadLive();
  return { items: openNeeds(rows, jobs), closed: closedNeeds(closedRows, jobs) };
}

export async function actOnNeed(id: string, action: NeedAction, answer: string): Promise<void> {
  if (action === "undo") {
    await undoNeed(id);
    return;
  }

  const { items } = await listNeeds();
  const item = items.find((row) => row.id === id || row.ids.includes(id));
  if (!item) throw new Error("That need is no longer open.");
  const ids = item.ids.length ? item.ids : [item.id];

  if (needsUseFixture()) {
    if (action === "answer") answerPatch(answer);
    const { rows } = fixtureRows();
    for (const needId of ids) {
      const row = rows.find((entry) => entry.id === needId);
      if (!row) continue;
      fixtureReopened.delete(needId);
      fixtureClosed.set(needId, {
        ...row,
        needs_sai: false,
        status: action === "done" ? "resolved" : action === "skip" ? "dismissed" : "open",
      });
    }
    return;
  }

  const key = supabaseApiKey();
  if (!key) throw new Error("SUPABASE_API_KEY not set");
  const patch =
    action === "answer" ? answerPatch(answer) : action === "done" ? donePatch() : skipPatch();
  for (const needId of ids) {
    await supabasePatch(`/attention_items?id=eq.${encodeURIComponent(needId)}`, key, patch);
  }

  if (action === "skip") {
    for (const needId of ids) {
      const rows = await fetchAll<NeedRow>(
        `/attention_items?select=id,job_fingerprints&id=eq.${encodeURIComponent(needId)}`,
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
}

async function undoNeed(id: string): Promise<void> {
  const { closed } = await listNeeds();
  if (!closed.some((row) => row.id === id)) throw new Error("That need is not in Resolved.");

  if (needsUseFixture()) {
    fixtureClosed.delete(id);
    fixtureReopened.add(id);
    return;
  }

  const key = supabaseApiKey();
  if (!key) throw new Error("SUPABASE_API_KEY not set");
  const rows = await fetchLimited<NeedRow>(
    `/attention_items?select=${NEED_COLUMNS}&id=eq.${encodeURIComponent(id)}`,
    key,
    1,
  );
  const row = rows[0];
  if (!row) throw new Error("That need is not in Resolved.");
  const fingerprints = row.job_fingerprints || [];
  const jobs = fingerprints.length
    ? await fetchAll<NeedJob>(
        `/jobs?select=${JOB_COLUMNS}&fingerprint=in.(${fingerprints.map((fp) => encodeURIComponent(fp)).join(",")})`,
        key,
      )
    : [];
  if (jobs.some((job) => job.status === "submitted")) {
    throw new Error("That job was already submitted.");
  }
  for (const fingerprint of jobsToRehold(row, jobs)) {
    await supabasePatch(
      `/jobs?fingerprint=eq.${encodeURIComponent(fingerprint)}&status=eq.skipped`,
      key,
      { status: "held" },
    );
  }
  await supabasePatch(`/attention_items?id=eq.${encodeURIComponent(id)}`, key, reopenPatch());
}
