import { describe, expect, it } from "vitest";
import {
  bucketSkipReason,
  buildMetricsSnapshot,
  isBackfill,
  isBackfillParked,
  isParkedAmazonAttention,
  latencyMin,
  median,
  ptDateKey,
} from "./metrics";
import type { AttentionRow, JobRow } from "./types";

const NOW = new Date("2026-12-28T20:00:00.000Z"); // 12:00 PM PT

function job(partial: Partial<JobRow> & Pick<JobRow, "fingerprint">): JobRow {
  return {
    company: "Acme",
    title: "Software Engineer",
    status: "submitted",
    ats: "greenhouse",
    location: "Remote",
    detected_at: "2026-12-28T18:00:00.000Z",
    applied_at: "2026-12-28T18:12:00.000Z",
    updated_at: "2026-12-28T18:12:00.000Z",
    posted_at: "2026-12-28T17:00:00.000Z",
    owner: "tsenta",
    notes: "",
    apply_url: "https://example.com/job",
    ...partial,
  };
}

function attention(partial: Partial<AttentionRow> & Pick<AttentionRow, "id">): AttentionRow {
  return {
    kind: "required_essay",
    company: "Acme",
    summary: "Need an essay",
    question: "Why this company?",
    status: "open",
    needs_sai: true,
    source: "jobops",
    resume_state: "waiting_on_sai",
    updated_at: "2026-12-28T19:00:00.000Z",
    ...partial,
  };
}

describe("PT date bucketing", () => {
  it("buckets timestamps on the America/Los_Angeles calendar day", () => {
    expect(ptDateKey(new Date("2026-12-28T07:30:00.000Z"))).toBe("2026-12-27");
    expect(ptDateKey(new Date("2026-12-28T08:00:00.000Z"))).toBe("2026-12-28");
  });
});

describe("median detect-to-submit latency", () => {
  it("returns the median of odd and even samples", () => {
    expect(median([10, 30, 20])).toBe(20);
    expect(median([10, 20, 30, 40])).toBe(25);
  });

  it("computes minutes from detected_at to applied_at and drops negatives", () => {
    expect(
      latencyMin(
        job({
          fingerprint: "a",
          detected_at: "2026-12-28T18:00:00.000Z",
          applied_at: "2026-12-28T18:12:30.000Z",
        }),
      ),
    ).toBe(12.5);
    expect(
      latencyMin(
        job({
          fingerprint: "b",
          detected_at: "2026-12-28T18:12:00.000Z",
          applied_at: "2026-12-28T18:00:00.000Z",
        }),
      ),
    ).toBeNull();
  });
});

describe("skip-reason grouping", () => {
  it("matches the snapshot regex buckets in order", () => {
    expect(bucketSkipReason(job({ fingerprint: "1", notes: "PERM required", status: "skipped" }))).toBe(
      "PERM / #LI-DNI",
    );
    expect(
      bucketSkipReason(job({ fingerprint: "2", notes: "candidate account required", status: "skipped" })),
    ).toBe("Account Required");
    expect(
      bucketSkipReason(job({ fingerprint: "3", notes: "company will not sponsor H-1B", status: "skipped" })),
    ).toBe("No Sponsorship");
    expect(bucketSkipReason(job({ fingerprint: "4", notes: "C2C contract role", status: "failed" }))).toBe(
      "Contract",
    );
    expect(
      bucketSkipReason(job({ fingerprint: "5", notes: "needs 8 years experience", status: "skipped" })),
    ).toBe("Experience / Stack");
    expect(bucketSkipReason(job({ fingerprint: "6", notes: "unrelated note", status: "skipped" }))).toBe("Other");
  });
});

describe("exclusions", () => {
  it("treats held jobs whose notes start with backfill as parked backfill", () => {
    expect(isBackfill(job({ fingerprint: "bf", notes: "backfill: parked hold" }))).toBe(true);
    expect(
      isBackfillParked(job({ fingerprint: "bf", status: "held", notes: "Backfill: historical" })),
    ).toBe(true);
    expect(isBackfillParked(job({ fingerprint: "live", status: "held", notes: "waiting on essay" }))).toBe(
      false,
    );
  });

  it("excludes parked Amazon identity verification attention items", () => {
    expect(
      isParkedAmazonAttention(
        attention({
          id: "amazon-identity-verification",
          company: "Amazon",
          summary: "Parked identity verification",
        }),
      ),
    ).toBe(true);
    expect(isParkedAmazonAttention(attention({ id: "essay-1", company: "Stripe" }))).toBe(false);
  });
});

describe("buildMetricsSnapshot", () => {
  it("computes today KPIs, 7-day submitted, median latency, and skip reasons in PT", () => {
    const jobs: JobRow[] = [
      job({
        fingerprint: "sub-today",
        status: "submitted",
        detected_at: "2026-12-28T18:00:00.000Z",
        applied_at: "2026-12-28T18:10:00.000Z",
        updated_at: "2026-12-28T18:10:00.000Z",
      }),
      job({
        fingerprint: "sub-today-2",
        status: "submitted",
        detected_at: "2026-12-28T17:00:00.000Z",
        applied_at: "2026-12-28T17:30:00.000Z",
        updated_at: "2026-12-28T17:30:00.000Z",
      }),
      job({
        fingerprint: "skip-today",
        status: "skipped",
        applied_at: null,
        notes: "does not sponsor visas",
        updated_at: "2026-12-28T16:00:00.000Z",
      }),
      job({
        fingerprint: "fail-today",
        status: "failed",
        applied_at: null,
        notes: "login required",
        updated_at: "2026-12-28T15:00:00.000Z",
      }),
      job({
        fingerprint: "sub-6d",
        status: "submitted",
        detected_at: "2026-12-22T18:00:00.000Z",
        applied_at: "2026-12-22T18:20:00.000Z",
        updated_at: "2026-12-22T18:20:00.000Z",
      }),
      job({
        fingerprint: "parked",
        status: "held",
        notes: "backfill: parked",
        applied_at: null,
        updated_at: "2026-12-28T14:00:00.000Z",
      }),
      job({
        fingerprint: "old-backfill-submit",
        status: "submitted",
        notes: "backfill: imported",
        detected_at: "2026-12-28T10:00:00.000Z",
        applied_at: "2026-12-28T10:05:00.000Z",
        updated_at: "2026-12-28T10:05:00.000Z",
      }),
    ];

    const items: AttentionRow[] = [
      attention({ id: "essay-1" }),
      attention({
        id: "amazon-identity-verification",
        company: "Amazon",
        summary: "identity verification parked",
      }),
      attention({ id: "bf-att", source: "backfill_parked", company: "OldCo" }),
    ];

    const snap = buildMetricsSnapshot(jobs, items, NOW);

    expect(snap.today_date_pt).toBe("2026-12-28");
    // Snapshot counts submitted backfill notes in KPIs; only held+backfill parked rows are dropped.
    expect(snap.kpis.submitted_today).toBe(3);
    expect(snap.kpis.skipped_today).toBe(1);
    expect(snap.kpis.failed_today).toBe(1);
    expect(snap.kpis.submitted_7d).toBe(4);
    expect(snap.kpis.median_latency_min).toBe(15);
    expect(snap.kpis.open_attention_count).toBe(1);
    expect(snap.daily).toHaveLength(14);
    expect(snap.daily[13]).toMatchObject({
      date: "2026-12-28",
      submitted: 3,
      skipped: 1,
      failed: 1,
    });
    expect(snap.skip_reasons.map((r) => r.reason)).toEqual(["Account Required", "No Sponsorship"]);
    expect(snap.recent_jobs.map((j) => j.company + j.status)).not.toContain("Acmeheld");
    expect(snap.recent_jobs.every((j) => !j.reason.toLowerCase().startsWith("backfill"))).toBe(true);
    expect(snap.recent_jobs.find((j) => j.status === "submitted")?.latency_min).toBeGreaterThan(0);
    expect(snap.attention_items).toHaveLength(1);
    expect(snap.attention_items[0].id).toBe("essay-1");
    expect(snap.updated_at_pt).toContain("PT");
    expect(snap.recent_jobs.find((j) => j.status === "submitted")?.lane).toBe("tsenta");
    expect(snap.lanes.map((lane) => lane.lane)).toEqual(["tsenta"]);
    expect(snap.lanes[0]).toMatchObject({ submitted: 4, skipped: 1, failed: 1 });
    expect(snap.latency_buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(4);
  });

  it("groups 14-day throughput and median latency by apply lane", () => {
    const snap = buildMetricsSnapshot(
      [
        job({
          fingerprint: "tsenta-fast",
          owner: "tsenta",
          detected_at: "2026-12-28T18:00:00.000Z",
          applied_at: "2026-12-28T18:10:00.000Z",
          updated_at: "2026-12-28T18:10:00.000Z",
        }),
        job({
          fingerprint: "apply-slow",
          owner: "applyengine",
          detected_at: "2026-12-28T16:00:00.000Z",
          applied_at: "2026-12-28T18:00:00.000Z",
          updated_at: "2026-12-28T18:00:00.000Z",
        }),
        job({
          fingerprint: "unowned-skip",
          owner: null,
          status: "skipped",
          applied_at: null,
          notes: "does not sponsor visas",
          updated_at: "2026-12-28T15:00:00.000Z",
        }),
      ],
      [],
      NOW,
    );

    expect(snap.lanes).toEqual([
      {
        lane: "tsenta",
        label: "Tsenta",
        submitted: 1,
        skipped: 0,
        failed: 0,
        median_latency_min: 10,
      },
      {
        lane: "applyengine",
        label: "ApplyEngine",
        submitted: 1,
        skipped: 0,
        failed: 0,
        median_latency_min: 120,
      },
      {
        lane: "unassigned",
        label: "Unassigned",
        submitted: 0,
        skipped: 1,
        failed: 0,
        median_latency_min: -1,
      },
    ]);
    expect(snap.recent_jobs.find((row) => row.company === "Acme" && row.latency_min === 120)?.lane).toBe(
      "applyengine",
    );
    expect(snap.latency_buckets).toEqual([
      { id: "under_15", label: "< 15 min", count: 1 },
      { id: "15_60", label: "15–60 min", count: 0 },
      { id: "1_4h", label: "1–4 hr", count: 1 },
      { id: "over_4h", label: "4 hr+", count: 0 },
    ]);
  });

  it("returns -1 median latency when no submissions in the 14-day window have latency", () => {
    const snap = buildMetricsSnapshot(
      [
        job({
          fingerprint: "no-detect",
          detected_at: null,
          applied_at: "2026-12-28T18:10:00.000Z",
        }),
      ],
      [],
      NOW,
    );
    expect(snap.kpis.median_latency_min).toBe(-1);
  });
});
