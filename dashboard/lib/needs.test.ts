import { describe, expect, it } from "vitest";
import {
  answerPatch,
  closedNeeds,
  donePatch,
  jobsToRehold,
  openNeeds,
  reopenPatch,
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
        row({
          id: "keep",
          job_fingerprints: ["fp-held"],
          summary: "Hold for Sai: form requires an Undergraduate Transcript upload and major GPA.",
        }),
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
    expect(items[0]?.ask).toBe("Upload your transcript and GPA");
  });

  it("hides test rows and collapses the same company, job, and ask", () => {
    const jobs: NeedJob[] = [
      {
        fingerprint: "fp-zoom",
        job_id: "8993058002",
        company: "ZoomInfo Technologies",
        title: "Senior Software Engineer",
        status: "held",
        notes: "held",
        apply_url: "https://example.com/zoom",
      },
    ];
    const items = openNeeds(
      [
        row({
          id: "job-hold-zoom-a",
          company: "ZoomInfo Technologies",
          question: "Application held for ZoomInfo Technologies — Senior Software Engineer (8993058002). What should the bot answer or do?",
          summary:
            "HELD before resume/apply: form requires visa sponsorship for work authorization? (Yes/No). Sai to decide.",
          job_fingerprints: ["fp-zoom"],
          job_ids: ["8993058002"],
        }),
        row({
          id: "job-hold-zoom-b",
          company: "ZoomInfo Technologies",
          question: "Application held for ZoomInfo Technologies — Senior Software Engineer (8993058002). What should the bot answer or do?",
          summary:
            "HELD before resume/apply: form requires visa sponsorship for work authorization? (Yes/No). Sai to decide.",
          job_fingerprints: ["fp-zoom"],
          job_ids: ["8993058002"],
          updated_at: "2026-12-29T19:00:00.000Z",
        }),
        row({ id: "resumewaketest-1", company: "ZoomInfo Technologies" }),
      ],
      jobs,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.ask).toBe("Do you need visa sponsorship? Yes / No / Skip");
    expect(items[0]?.role).toBe("Senior Software Engineer");
    expect(items[0]?.apply_url).toBe("https://example.com/zoom");
    expect(items[0]?.ids).toEqual(["job-hold-zoom-a", "job-hold-zoom-b"]);
  });

  it("shows Prophet's role and posting when job_ids stores the fingerprint", () => {
    const items = openNeeds(
      [
        row({
          id: "prophet-security-no-ai-essay",
          kind: "required_essay",
          company: "Prophet Security",
          question: "Why are you interested in this role at Prophet Security in a few sentences without using AI?",
          summary: "Held Dec 29 backlog clear: required essay asks why interested.",
          job_ids: ["3e0777d23bc776d26555403546eb8dfacdbb9342"],
          job_fingerprints: [],
        }),
      ],
      [
        {
          fingerprint: "3e0777d23bc776d26555403546eb8dfacdbb9342",
          job_id: "021da6e5-4e31-4f51-ad1a-d8127b4260d8",
          company: "Prophet Security",
          title: "Senior Software Engineer, Backend",
          status: "held",
          notes: "held for essay",
          apply_url: "https://jobs.ashbyhq.com/prophet-security/021da6e5-4e31-4f51-ad1a-d8127b4260d8",
        },
      ],
    );
    expect(items[0]?.role).toBe("Senior Software Engineer, Backend");
    expect(items[0]?.apply_url).toBe("https://jobs.ashbyhq.com/prophet-security/021da6e5-4e31-4f51-ad1a-d8127b4260d8");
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

  it("reopens a closed row for Sai", () => {
    expect(reopenPatch()).toEqual({ needs_sai: true, status: "open" });
  });
});

describe("closedNeeds", () => {
  it("keeps done, skipped, and answered rows and drops rows still waiting on Sai", () => {
    const jobs: NeedJob[] = [
      { fingerprint: "fp-held", job_id: "1", status: "held", notes: "held", apply_url: null },
    ];
    const items = closedNeeds(
      [
        row({ id: "open" }),
        row({ id: "done", status: "resolved", needs_sai: false, job_fingerprints: ["fp-held"] }),
        row({ id: "skipped", status: "dismissed", needs_sai: false }),
        row({ id: "answered", status: "open", needs_sai: false }),
        row({ id: "backfill", source: "backfill_parked", status: "resolved", needs_sai: false }),
      ],
      jobs,
    );
    expect(items.map((item) => item.id)).toEqual(["done", "skipped", "answered"]);
    expect(items[0]?.outcome).toBe("Done");
    expect(items[1]?.outcome).toBe("Skipped");
    expect(items[2]?.outcome).toBe("Answered");
  });
});

describe("jobsToRehold", () => {
  it("returns skipped non-backfill jobs so undo can put the hold back", () => {
    const item = row({ id: "skipped", job_fingerprints: ["fp-skip", "fp-backfill", "fp-sent"] });
    const jobs: NeedJob[] = [
      { fingerprint: "fp-skip", job_id: "1", status: "skipped", notes: "needs transcript", apply_url: null },
      { fingerprint: "fp-backfill", job_id: "2", status: "skipped", notes: "backfill: old hold", apply_url: null },
      { fingerprint: "fp-sent", job_id: "3", status: "submitted", notes: "submitted", apply_url: null },
    ];
    expect(jobsToRehold(item, jobs)).toEqual(["fp-skip"]);
  });
});
