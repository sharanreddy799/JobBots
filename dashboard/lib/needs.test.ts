import { describe, expect, it } from "vitest";
import {
  answerPatch,
  donePatch,
  openNeeds,
  skipPatch,
  type NeedJob,
  type NeedRow,
} from "./needs";

const now = "2026-12-29T20:00:00.000Z";

function row(partial: Partial<NeedRow> & Pick<NeedRow, "id">): NeedRow {
  return {
    kind: "job_hold",
    company: "Acme",
    summary: "Held for a missing answer.",
    question: "What should the bot answer?",
    status: "open",
    needs_sai: true,
    source: "jobs_trigger",
    resume_state: "waiting_on_sai",
    requires_human_words: false,
    job_ids: [],
    job_fingerprints: [],
    updated_at: now,
    ...partial,
  };
}

describe("openNeeds", () => {
  it("keeps open rows that need Sai and drops parked or finished jobs", () => {
    const jobs: NeedJob[] = [
      { fingerprint: "fp-held", job_id: "1", status: "held", notes: "held for transcript", apply_url: null },
      { fingerprint: "fp-sent", job_id: "2", status: "submitted", notes: "submitted", apply_url: null },
    ];
    const items = openNeeds(
      [
        row({ id: "keep", job_fingerprints: ["fp-held"] }),
        row({ id: "sent", job_fingerprints: ["fp-sent"] }),
        row({ id: "closed", status: "resolved", needs_sai: false }),
        row({
          id: "amazon-hold",
          company: "Amazon",
          summary: "parked behind amazon identity verification",
          job_fingerprints: ["fp-held"],
        }),
        row({ id: "backfill", source: "backfill_parked" }),
      ],
      jobs,
    );
    expect(items.map((item) => item.id)).toEqual(["keep"]);
    expect(items[0]?.note).toContain("transcript");
  });
});

describe("need actions", () => {
  it("saves a typed answer as Sai", () => {
    expect(answerPatch("  https://example.com/exercise  ")).toEqual({
      needs_sai: false,
      answer_text: "https://example.com/exercise",
      answered_by: "Sai",
      answer_source: "sai_chat",
    });
  });

  it("rejects an empty answer", () => {
    expect(() => answerPatch("   ")).toThrow(/answer/i);
  });

  it("marks done without inventing an answer", () => {
    expect(donePatch()).toEqual({ needs_sai: false, status: "resolved" });
  });

  it("dismisses a skipped row", () => {
    expect(skipPatch()).toEqual({ needs_sai: false, status: "dismissed" });
  });
});
