import { describe, expect, it } from "vitest";
import {
  bucketSkipReason,
  buildEarlySignal,
  buildMetricsSnapshot,
  filterScopeHint,
  isBackfill,
  isBackfillParked,
  isParkedAmazonAttention,
  latencyMin,
  median,
  postToApplyMin,
  postedPrecision,
  primaryLatency,
  ptDateKey,
  submittedKpiDisplay,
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
    posted_at_precision: "exact",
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
    expect(snap.kpis.median_latency_min).toBe(25);
    expect(snap.kpis.median_detect_latency_min).toBe(15);
    expect(snap.kpis.open_attention_count).toBe(1);
    expect(snap.daily).toHaveLength(14);
    expect(snap.daily[13]).toMatchObject({
      date: "2026-12-28",
      submitted: 3,
      skipped: 1,
      failed: 1,
      traction: 0,
    });
    expect(snap.applied_in_range).toBe(4);
    expect(snap.traction_in_range).toBe(0);
    expect(snap.skip_reasons.map((r) => r.reason)).toEqual(["Account Required", "No Sponsorship"]);
    expect(snap.recent_jobs.map((j) => j.company + j.status)).not.toContain("Acmeheld");
    expect(snap.recent_jobs.every((j) => !j.reason.toLowerCase().startsWith("backfill"))).toBe(true);
    expect(snap.recent_jobs.find((j) => j.status === "submitted")?.latency_min).toBeGreaterThan(0);
    expect(snap.attention_items).toHaveLength(1);
    expect(snap.attention_items[0].id).toBe("essay-1");
    expect(snap.attention_items[0].summary).toBe('Write the required essay: "Why this company?"');
    expect(snap.attention_items[0].title).toContain("Acme");
    expect(snap.updated_at_pt).toContain("PT");
    expect(snap.recent_jobs.find((j) => j.status === "submitted")?.lane).toBe("tsenta");
    expect(snap.lanes.map((lane) => lane.lane)).toEqual(["tsenta"]);
    expect(snap.lanes[0]).toMatchObject({ submitted: 4, skipped: 1, failed: 1 });
    expect(snap.latency_buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(4);
  });

  it("links an attention row to its job when job_ids holds the fingerprint", () => {
    const snap = buildMetricsSnapshot(
      [
        job({
          fingerprint: "3e0777d23bc776d26555403546eb8dfacdbb9342",
          job_id: "021da6e5-4e31-4f51-ad1a-d8127b4260d8",
          company: "Prophet Security",
          title: "Senior Software Engineer, Backend",
          status: "held",
          notes: "backfill:claims+tracker; orig_status=held",
          apply_url: "https://jobs.ashbyhq.com/prophet-security/021da6e5-4e31-4f51-ad1a-d8127b4260d8",
        }),
      ],
      [
        attention({
          id: "prophet-security-no-ai-essay",
          company: "Prophet Security",
          question: "Why are you interested in this role at Prophet Security in a few sentences without using AI?",
          summary: "Held Dec 29 backlog clear: required essay asks why interested.",
          job_ids: ["3e0777d23bc776d26555403546eb8dfacdbb9342"],
          job_fingerprints: ["3e0777d23bc776d26555403546eb8dfacdbb9342"],
        }),
      ],
      NOW,
    );
    expect(snap.attention_items).toHaveLength(1);
    expect(snap.attention_items[0]?.title).toBe("Prophet Security · Senior Software Engineer, Backend");
    expect(snap.attention_items[0]?.role).toBe("Senior Software Engineer, Backend");
    expect(snap.attention_items[0]?.url).toBe(
      "https://jobs.ashbyhq.com/prophet-security/021da6e5-4e31-4f51-ad1a-d8127b4260d8",
    );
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
        median_latency_min: 70,
      },
      {
        lane: "applyengine",
        label: "ApplyEngine",
        submitted: 1,
        skipped: 0,
        failed: 0,
        median_latency_min: 60,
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
    expect(snap.recent_jobs.find((row) => row.lane === "applyengine")?.latency_min).toBe(60);
    expect(snap.recent_jobs.find((row) => row.lane === "applyengine")?.detect_to_apply_min).toBe(120);
    expect(snap.latency_buckets).toEqual([
      { id: "under_15", label: "< 15 min", count: 0 },
      { id: "15_60", label: "15–60 min", count: 0 },
      { id: "1_4h", label: "1–4 hr", count: 2 },
      { id: "over_4h", label: "4 hr+", count: 0 },
    ]);
  });

  it("returns -1 median latency when no submissions in the 14-day window have latency", () => {
    const snap = buildMetricsSnapshot(
      [
        job({
          fingerprint: "no-detect",
          detected_at: null,
          posted_at: null,
          applied_at: "2026-12-28T18:10:00.000Z",
        }),
      ],
      [],
      NOW,
    );
    expect(snap.kpis.median_latency_min).toBe(-1);
  });

  it("honors a 7-day range and paginates the applications feed", () => {
    const jobs: JobRow[] = Array.from({ length: 5 }, (_, index) =>
      job({
        fingerprint: `page-${index}`,
        company: `Co ${index}`,
        detected_at: `2026-12-28T1${index}:00:00.000Z`,
        applied_at: `2026-12-28T1${index}:10:00.000Z`,
        updated_at: `2026-12-28T1${index}:10:00.000Z`,
        ats: index % 2 === 0 ? "greenhouse" : "lever",
      }),
    );
    const snap = buildMetricsSnapshot(jobs, [], NOW, {
      range: "7d",
      page: 2,
      pageSize: 2,
      ats: "greenhouse",
    });
    expect(snap.range).toBe("7d");
    expect(snap.daily).toHaveLength(7);
    expect(snap.feed.page).toBe(2);
    expect(snap.feed.page_size).toBe(2);
    expect(snap.feed.total).toBe(3);
    expect(snap.recent_jobs).toHaveLength(1);
    expect(snap.recent_jobs.every((row) => row.ats === "greenhouse")).toBe(true);
    expect(snap.ats_options).toEqual(["greenhouse", "lever"]);
  });
});

describe("early signal telemetry", () => {
  it("marks searching when a job was detected in the last 15 minutes", () => {
    const signal = buildEarlySignal(
      [
        job({
          fingerprint: "fresh",
          status: "submitted",
          detected_at: "2026-12-28T19:50:00.000Z",
          updated_at: "2026-12-28T19:52:00.000Z",
        }),
      ],
      NOW,
    );
    expect(signal.active).toBe(true);
    expect(signal.state).toBe("searching");
    expect(signal.recent_15m_count).toBe(1);
    expect(signal.last_signal_at_pt).toContain("PT");
  });

  it("stays watching when claimed rows are stale and nothing arrived recently", () => {
    const signal = buildEarlySignal(
      [
        job({
          fingerprint: "stale-claim",
          status: "claimed",
          detected_at: "2026-12-22T21:04:00.000Z",
          updated_at: "2026-12-23T18:13:00.000Z",
          applied_at: null,
        }),
      ],
      NOW,
    );
    expect(signal.active).toBe(false);
    expect(signal.state).toBe("watching");
    expect(signal.active_count).toBe(1);
    expect(signal.recent_15m_count).toBe(0);
  });
});

describe("post-to-apply latency", () => {
  it("computes posted_at to applied_at and drops negatives", () => {
    expect(
      postToApplyMin(
        job({
          fingerprint: "post",
          posted_at: "2026-12-28T17:00:00.000Z",
          applied_at: "2026-12-28T18:12:00.000Z",
        }),
      ),
    ).toBe(72);
    expect(
      postToApplyMin(
        job({
          fingerprint: "neg",
          posted_at: "2026-12-28T19:00:00.000Z",
          applied_at: "2026-12-28T18:00:00.000Z",
        }),
      ),
    ).toBeNull();
  });

  it("labels midnight posted_at as date-only when precision is missing", () => {
    expect(
      postedPrecision(
        job({
          fingerprint: "pt-midnight",
          posted_at: "2026-12-28T08:00:00.000Z",
          posted_at_precision: null,
        }),
      ),
    ).toBe("day");
    expect(
      postedPrecision(
        job({
          fingerprint: "utc-midnight",
          posted_at: "2026-12-28T00:00:00.000Z",
          posted_at_precision: null,
        }),
      ),
    ).toBe("day");
    expect(
      postedPrecision(
        job({
          fingerprint: "exact",
          posted_at: "2026-12-28T17:15:06.000Z",
          posted_at_precision: "exact",
        }),
      ),
    ).toBe("exact");
  });

  it("falls back to detect-to-apply when posted_at is missing", () => {
    const result = primaryLatency(
      job({
        fingerprint: "fallback",
        posted_at: null,
        detected_at: "2026-12-28T18:00:00.000Z",
        applied_at: "2026-12-28T18:12:00.000Z",
      }),
    );
    expect(result).toEqual({
      minutes: 12,
      source: "detect",
      precision: null,
      detect_to_apply_min: 12,
      post_to_apply_min: null,
    });
  });

  it("uses post-to-apply as the snapshot primary latency and keeps detect as secondary", () => {
    const snap = buildMetricsSnapshot(
      [
        job({
          fingerprint: "exact-post",
          posted_at: "2026-12-28T17:00:00.000Z",
          posted_at_precision: "exact",
          detected_at: "2026-12-28T18:00:00.000Z",
          applied_at: "2026-12-28T18:10:00.000Z",
        }),
        job({
          fingerprint: "date-only",
          posted_at: "2026-12-28T08:00:00.000Z",
          posted_at_precision: null,
          detected_at: "2026-12-28T18:00:00.000Z",
          applied_at: "2026-12-28T18:20:00.000Z",
        }),
        job({
          fingerprint: "no-post",
          posted_at: null,
          detected_at: "2026-12-28T18:00:00.000Z",
          applied_at: "2026-12-28T18:30:00.000Z",
        }),
      ],
      [],
      NOW,
    );
    expect(snap.kpis.median_latency_min).toBe(70);
    expect(snap.kpis.median_detect_latency_min).toBe(20);
    expect(snap.kpis.median_exact_post_latency_min).toBe(70);
    const dateOnly = snap.recent_jobs.find((row) => row.post_to_apply_min === 620);
    expect(dateOnly?.posted_precision).toBe("day");
    expect(dateOnly?.latency_source).toBe("post");
    const fallback = snap.recent_jobs.find((row) => row.latency_source === "detect");
    expect(fallback?.latency_min).toBe(30);
    expect(fallback?.detect_to_apply_min).toBe(30);
  });
});

describe("volume traction", () => {
  it("buckets traction kinds by the PT date of updated_at and totals the selected range", () => {
    const snap = buildMetricsSnapshot(
      [
        job({
          fingerprint: "applied-today",
          applied_at: "2026-12-28T18:10:00.000Z",
          updated_at: "2026-12-28T18:10:00.000Z",
        }),
        job({
          fingerprint: "applied-yesterday",
          detected_at: "2026-12-27T18:00:00.000Z",
          applied_at: "2026-12-27T18:20:00.000Z",
          updated_at: "2026-12-27T18:20:00.000Z",
        }),
      ],
      [
        attention({
          id: "recruiter-today",
          kind: "recruiter_email",
          status: "resolved",
          needs_sai: false,
          updated_at: "2026-12-28T19:00:00.000Z",
        }),
        attention({
          id: "interview-yesterday",
          kind: "interview",
          status: "open",
          updated_at: "2026-12-27T20:00:00.000Z",
        }),
        attention({
          id: "phone-pt-boundary",
          kind: "phone_screen",
          status: "open",
          updated_at: "2026-12-28T07:30:00.000Z",
        }),
        attention({
          id: "assessment-today",
          kind: "assessment",
          status: "open",
          updated_at: "2026-12-28T16:00:00.000Z",
        }),
        attention({
          id: "offer-today",
          kind: "offer",
          status: "open",
          updated_at: "2026-12-28T17:00:00.000Z",
        }),
        attention({
          id: "reminder-today",
          kind: "interview_reminder",
          status: "open",
          updated_at: "2026-12-28T18:00:00.000Z",
        }),
        attention({
          id: "essay-not-traction",
          kind: "required_essay",
          updated_at: "2026-12-28T19:10:00.000Z",
        }),
      ],
      NOW,
    );

    expect(snap.daily.find((day) => day.date === "2026-12-27")).toMatchObject({
      submitted: 1,
      traction: 2,
    });
    expect(snap.daily.find((day) => day.date === "2026-12-28")).toMatchObject({
      submitted: 1,
      traction: 4,
    });
    expect(snap.applied_in_range).toBe(2);
    expect(snap.traction_in_range).toBe(6);
    expect(snap.attention_items.map((item) => item.id)).toEqual([
      "interview-yesterday",
      "phone-pt-boundary",
      "assessment-today",
      "offer-today",
      "reminder-today",
      "essay-not-traction",
    ]);
    expect(snap.kpis.open_attention_count).toBe(6);
  });

  it("excludes dismissed, backfill_parked, and parked Amazon traction rows", () => {
    const snap = buildMetricsSnapshot(
      [],
      [
        attention({
          id: "keep-recruiter",
          kind: "recruiter_email",
          status: "resolved",
          updated_at: "2026-12-28T18:00:00.000Z",
        }),
        attention({
          id: "dismissed-recruiter",
          kind: "recruiter_email",
          status: "dismissed",
          updated_at: "2026-12-28T18:05:00.000Z",
        }),
        attention({
          id: "parked-backfill",
          kind: "interview",
          source: "backfill_parked",
          updated_at: "2026-12-28T18:10:00.000Z",
        }),
        attention({
          id: "amazon-identity-verification",
          kind: "recruiter_email",
          company: "Amazon",
          summary: "Parked identity verification",
          updated_at: "2026-12-28T18:15:00.000Z",
        }),
      ],
      NOW,
    );

    expect(snap.daily.find((day) => day.date === "2026-12-28")?.traction).toBe(1);
    expect(snap.traction_in_range).toBe(1);
    expect(snap.applied_in_range).toBe(0);
    expect(snap.attention_items).toHaveLength(0);
  });

  it("drops traction outside the selected range and sums weekly buckets for all history", () => {
    const items: AttentionRow[] = [
      attention({
        id: "in-7d",
        kind: "offer",
        updated_at: "2026-12-26T18:00:00.000Z",
      }),
      attention({
        id: "outside-7d",
        kind: "offer",
        updated_at: "2026-12-10T18:00:00.000Z",
      }),
    ];
    const week = buildMetricsSnapshot([], items, NOW, { range: "7d" });
    expect(week.daily).toHaveLength(7);
    expect(week.traction_in_range).toBe(1);
    expect(week.daily.find((day) => day.date === "2026-12-26")?.traction).toBe(1);

    const jobs: JobRow[] = Array.from({ length: 100 }, (_, index) =>
      job({
        fingerprint: `old-${index}`,
        detected_at: `2026-09-${String((index % 28) + 1).padStart(2, "0")}T18:00:00.000Z`,
        applied_at: `2026-09-${String((index % 28) + 1).padStart(2, "0")}T18:10:00.000Z`,
        updated_at: `2026-09-${String((index % 28) + 1).padStart(2, "0")}T18:10:00.000Z`,
      }),
    );
    const all = buildMetricsSnapshot(
      jobs,
      [
        attention({
          id: "old-traction",
          kind: "interview",
          updated_at: "2026-09-02T18:00:00.000Z",
        }),
      ],
      NOW,
      { range: "all" },
    );
    expect(all.daily.length).toBeGreaterThan(0);
    expect(all.daily.every((bucket) => typeof bucket.traction === "number")).toBe(true);
    expect(all.traction_in_range).toBe(1);
    expect(all.daily.reduce((sum, bucket) => sum + bucket.traction, 0)).toBe(1);
    expect(all.applied_in_range).toBe(100);
  });
});

describe("range- and filter-aware submitted KPI", () => {
  const jobs: JobRow[] = [
    job({
      fingerprint: "today-tsenta-gh",
      owner: "tsenta",
      ats: "greenhouse",
      company: "Stripe",
      applied_at: "2026-12-28T18:10:00.000Z",
      updated_at: "2026-12-28T18:10:00.000Z",
      detected_at: "2026-12-28T18:00:00.000Z",
      posted_at: "2026-12-28T17:00:00.000Z",
    }),
    job({
      fingerprint: "today-apply-lever",
      owner: "applyengine",
      ats: "lever",
      company: "Plaid",
      applied_at: "2026-12-28T17:10:00.000Z",
      updated_at: "2026-12-28T17:10:00.000Z",
      detected_at: "2026-12-28T16:00:00.000Z",
      posted_at: "2026-12-28T16:40:00.000Z",
    }),
    job({
      fingerprint: "day-10-tsenta",
      owner: "tsenta",
      ats: "greenhouse",
      company: "Vercel",
      applied_at: "2026-12-18T18:20:00.000Z",
      updated_at: "2026-12-18T18:20:00.000Z",
      detected_at: "2026-12-18T18:00:00.000Z",
      posted_at: "2026-12-18T16:00:00.000Z",
    }),
    job({
      fingerprint: "day-20-apply",
      owner: "applyengine",
      ats: "lever",
      company: "Notion",
      applied_at: "2026-12-08T18:20:00.000Z",
      updated_at: "2026-12-08T18:20:00.000Z",
      detected_at: "2026-12-08T18:00:00.000Z",
      posted_at: "2026-12-08T14:00:00.000Z",
    }),
    job({
      fingerprint: "skip-today-tsenta",
      owner: "tsenta",
      ats: "greenhouse",
      company: "Linear",
      status: "skipped",
      applied_at: null,
      notes: "does not sponsor visas",
      updated_at: "2026-12-28T16:00:00.000Z",
      detected_at: "2026-12-28T15:50:00.000Z",
    }),
    job({
      fingerprint: "fail-day-10-apply",
      owner: "applyengine",
      ats: "lever",
      company: "Datadog",
      status: "failed",
      applied_at: null,
      notes: "login required",
      updated_at: "2026-12-18T15:00:00.000Z",
      detected_at: "2026-12-18T14:50:00.000Z",
    }),
  ];

  it("counts submitted_in_range for 7d, 14d, 30d, and all", () => {
    const week = buildMetricsSnapshot(jobs, [], NOW, { range: "7d" });
    const twoWeeks = buildMetricsSnapshot(jobs, [], NOW, { range: "14d" });
    const month = buildMetricsSnapshot(jobs, [], NOW, { range: "30d" });
    const all = buildMetricsSnapshot(jobs, [], NOW, { range: "all" });

    expect(week.kpis.submitted_in_range).toBe(2);
    expect(twoWeeks.kpis.submitted_in_range).toBe(3);
    expect(month.kpis.submitted_in_range).toBe(4);
    expect(all.kpis.submitted_in_range).toBe(4);
    expect(week.kpis.submitted_7d).toBe(2);
    expect(twoWeeks.kpis.submitted_7d).toBe(2);
    expect(month.applied_in_range).toBe(4);
  });

  it("updates submitted_in_range when lane or ATS filters change", () => {
    const tsenta = buildMetricsSnapshot(jobs, [], NOW, { range: "30d", lane: "tsenta" });
    const lever = buildMetricsSnapshot(jobs, [], NOW, { range: "30d", ats: "lever" });
    const search = buildMetricsSnapshot(jobs, [], NOW, { range: "30d", q: "plaid" });

    expect(tsenta.kpis.submitted_in_range).toBe(2);
    expect(lever.kpis.submitted_in_range).toBe(2);
    expect(search.kpis.submitted_in_range).toBe(1);
    expect(tsenta.kpis.submitted_today).toBe(1);
    expect(lever.kpis.submitted_today).toBe(1);
  });

  it("labels the submitted KPI with the active range and filtered count", () => {
    const week = buildMetricsSnapshot(jobs, [], NOW, { range: "7d" });
    const month = buildMetricsSnapshot(jobs, [], NOW, { range: "30d", lane: "applyengine", ats: "lever" });
    const all = buildMetricsSnapshot(jobs, [], NOW, { range: "all" });

    expect(submittedKpiDisplay(week, { range: "7d" })).toMatchObject({
      label: "Submitted · 7d",
      value: "2",
    });
    expect(submittedKpiDisplay(month, { range: "30d", lane: "applyengine", ats: "lever" })).toMatchObject({
      label: "Submitted · 30d",
      value: "2",
    });
    expect(submittedKpiDisplay(all, { range: "all" }).label).toBe("Submitted · All");
    expect(submittedKpiDisplay(month, { range: "30d", lane: "applyengine", ats: "lever" }).tip).toContain(
      "ApplyEngine",
    );
    expect(submittedKpiDisplay(month, { range: "30d", lane: "applyengine", ats: "lever" }).tip).toContain("lever");
  });

  it("updates range-scoped charts and today KPIs when lane or ATS filters change", () => {
    const unfiltered = buildMetricsSnapshot(jobs, [], NOW, { range: "14d" });
    const tsenta = buildMetricsSnapshot(jobs, [], NOW, { range: "14d", lane: "tsenta" });
    const lever = buildMetricsSnapshot(jobs, [], NOW, { range: "14d", ats: "lever" });

    expect(unfiltered.applied_in_range).toBe(3);
    expect(tsenta.applied_in_range).toBe(2);
    expect(lever.applied_in_range).toBe(1);
    expect(tsenta.daily.find((day) => day.date === "2026-12-28")?.submitted).toBe(1);
    expect(lever.lanes.map((lane) => lane.lane)).toEqual(["applyengine"]);
    expect(tsenta.skip_reasons.map((reason) => reason.reason)).toEqual(["No Sponsorship"]);
    expect(lever.skip_reasons.map((reason) => reason.reason)).toEqual(["Account Required"]);
    expect(tsenta.kpis.skipped_today).toBe(1);
    expect(lever.kpis.failed_today).toBe(0);
    expect(lever.kpis.median_latency_min).not.toBe(unfiltered.kpis.median_latency_min);
    expect(filterScopeHint({ lane: "tsenta", ats: "greenhouse" })).toContain("Tsenta");
    expect(filterScopeHint({ lane: "tsenta", ats: "greenhouse" })).toContain("greenhouse");
  });
});
