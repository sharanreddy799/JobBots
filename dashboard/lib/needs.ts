import { isExcludedAttention, isOpenAttention } from "./metrics";
import type { AttentionRow } from "./types";

export type NeedRow = AttentionRow & {
  requires_human_words?: boolean | null;
  job_ids?: string[] | null;
  job_fingerprints?: string[] | null;
};

export type NeedJob = {
  fingerprint: string;
  job_id: string | null;
  status: string | null;
  notes: string | null;
  apply_url: string | null;
};

export type NeedItem = {
  id: string;
  kind: string;
  company: string;
  question: string;
  summary: string;
  note: string;
  requires_human_words: boolean;
  updated_at: string;
  apply_url: string;
};

export type NeedAction = "answer" | "done" | "skip";

function linkedJobs(item: NeedRow, jobs: NeedJob[]): NeedJob[] {
  const fingerprints = new Set(item.job_fingerprints || []);
  const ids = new Set(item.job_ids || []);
  return jobs.filter(
    (job) => fingerprints.has(job.fingerprint) || (job.job_id ? ids.has(job.job_id) : false),
  );
}

function jobsFinished(item: NeedRow, jobs: NeedJob[]): boolean {
  const linked = linkedJobs(item, jobs);
  return linked.length > 0 && linked.every((job) => job.status === "submitted" || job.status === "skipped");
}

export function openNeeds(rows: NeedRow[], jobs: NeedJob[]): NeedItem[] {
  return rows
    .filter((item) => isOpenAttention(item) && !isExcludedAttention(item) && !jobsFinished(item, jobs))
    .map((item) => {
      const linked = linkedJobs(item, jobs)[0];
      return {
        id: item.id,
        kind: item.kind || "",
        company: (item.company || "").trim() || "Unknown",
        question: (item.question || "").trim(),
        summary: (item.summary || "").trim(),
        note: (linked?.notes || "").trim(),
        requires_human_words: item.requires_human_words === true,
        updated_at: item.updated_at || "",
        apply_url: linked?.apply_url || "",
      };
    });
}

export function answerPatch(answer: string): {
  needs_sai: false;
  answer_text: string;
  answered_by: "Sai";
  answer_source: "sai_chat";
} {
  const text = answer.trim();
  if (!text) throw new Error("Answer is required.");
  return {
    needs_sai: false,
    answer_text: text,
    answered_by: "Sai",
    answer_source: "sai_chat",
  };
}

export function donePatch(): { needs_sai: false; status: "resolved" } {
  return { needs_sai: false, status: "resolved" };
}

export function skipPatch(): { needs_sai: false; status: "dismissed" } {
  return { needs_sai: false, status: "dismissed" };
}
