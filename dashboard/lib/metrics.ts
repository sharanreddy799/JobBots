import type {
  AttentionItem,
  AttentionRow,
  DailyBucket,
  JobRow,
  LaneBucket,
  LatencyBucket,
  MetricsSnapshot,
  RecentJob,
  SkipReason,
} from "./types";

export const PT_TIME_ZONE = "America/Los_Angeles";
export const DAYS = 14;
export const RECENT_LIMIT = 40;

const KIND_LABELS: Record<string, string> = {
  tsenta_message: "Tsenta message",
  recruiter_email: "Recruiter email",
  interview_reminder: "Interview reminder",
  required_essay: "Required essay",
  salary_answer: "Salary answer",
};

const BUCKETS: Array<[string, RegExp]> = [
  ["PERM / #LI-DNI", /\bperm\b|#li-dni|li-dni|labor[- ]cert/i],
  [
    "Account Required",
    /account[_ ]required|candidate account|requires an account|sign[- ]?in required|login required/i,
  ],
  [
    "No Sponsorship",
    /no[- ]sponsorship|not sponsor|does not sponsor|unable to offer sponsorship|without sponsorship|sponsorship (?:is )?not|will not sponsor|won't sponsor|no h-?1b|cannot sponsor|can't sponsor|no visa sponsorship|sponsorship unavailable|not offer(?:ing)? sponsorship/i,
  ],
  ["Contract", /\bcontract\b|\bc2c\b|contract-to-hire|\bcontractor\b/i],
  [
    "Experience / Stack",
    /role-fit|role fit|stack|experience|\byrs\b|\byears\b|wrong field|wrong specialty|not core|new grad|django|\.net|c\+\+|robotics|embedded|forward-deployed|people manager/i,
  ],
];

const BUCKET_ORDER = [...BUCKETS.map(([name]) => name), "Other"];

const LANE_ORDER = ["tsenta", "applyengine", "unassigned"];

const LATENCY_BUCKETS: Array<{ id: string; label: string; max: number }> = [
  { id: "under_15", label: "< 15 min", max: 15 },
  { id: "15_60", label: "15–60 min", max: 60 },
  { id: "1_4h", label: "1–4 hr", max: 240 },
  { id: "over_4h", label: "4 hr+", max: Number.POSITIVE_INFINITY },
];

export function parseTs(value: string | null | undefined): Date | null {
  if (!value || typeof value !== "string") return null;
  const parsed = new Date(value.trim());
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function ptParts(date: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PT_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const out: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") out[part.type] = part.value;
  }
  return out;
}

export function ptDateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: PT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function fmtPt(date: Date | null, withYear = false): string {
  if (!date) return "";
  const parts = ptParts(date);
  const hour = parts.hour ?? "12";
  const minute = parts.minute ?? "00";
  const dayPeriod = (parts.dayPeriod ?? "AM").toUpperCase();
  const stamp = withYear
    ? `${parts.month} ${parts.day}, ${parts.year}, `
    : `${parts.month} ${parts.day}, `;
  return `${stamp}${hour}:${minute} ${dayPeriod} PT`;
}

export function notesOf(job: JobRow): string {
  return (job.notes || "").trim();
}

export function isBackfill(job: JobRow): boolean {
  return notesOf(job).toLowerCase().startsWith("backfill");
}

export function isBackfillParked(job: JobRow): boolean {
  return job.status === "held" && isBackfill(job);
}

export function isParkedAmazonAttention(item: AttentionRow): boolean {
  const blob = [item.id, item.company, item.summary, item.question, item.source]
    .map((value) => String(value || ""))
    .join(" ")
    .toLowerCase();
  return blob.includes("amazon") && (blob.includes("identity") || blob.includes("verification") || blob.includes("parked"));
}

export function clean(value: string, max: number): string {
  const text = (value || "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  let cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.6) cut = cut.slice(0, space);
  return cut.replace(/[ ,;:.\-]+$/g, "") + "…";
}

export function shortReason(job: JobRow, max: number): string {
  let text = clean(notesOf(job), 4000);
  text = text.split(/\bcd \/workspace|\bpython3 scripts\//)[0]?.trim() ?? "";
  return clean(text, max);
}

export function bucketSkipReason(job: JobRow): string {
  const text = `${notesOf(job)} ${job.title || ""}`;
  for (const [name, rx] of BUCKETS) {
    if (rx.test(text)) return name;
  }
  return "Other";
}

export function laneOf(job: JobRow): string {
  const owner = (job.owner || "").trim().toLowerCase();
  if (owner === "tsenta" || owner === "tsentabot") return "tsenta";
  if (owner === "applyengine") return "applyengine";
  return owner || "unassigned";
}

export function laneLabel(lane: string): string {
  if (lane === "tsenta") return "Tsenta";
  if (lane === "applyengine") return "ApplyEngine";
  if (lane === "unassigned") return "Unassigned";
  return lane;
}

function latencyBucketId(minutes: number): string {
  for (const bucket of LATENCY_BUCKETS) {
    if (minutes < bucket.max) return bucket.id;
  }
  return "over_4h";
}

export function eventTime(job: JobRow): Date | null {
  if (job.status === "submitted") {
    return parseTs(job.applied_at) || parseTs(job.updated_at) || parseTs(job.detected_at);
  }
  return parseTs(job.updated_at) || parseTs(job.detected_at);
}

export function latestTime(job: JobRow): Date | null {
  const dates = [parseTs(job.updated_at), parseTs(job.applied_at), parseTs(job.detected_at)].filter(
    (value): value is Date => Boolean(value),
  );
  if (!dates.length) return null;
  return dates.reduce((latest, current) => (current > latest ? current : latest));
}

export function latencyMin(job: JobRow): number | null {
  const detected = parseTs(job.detected_at);
  const applied = parseTs(job.applied_at);
  if (!detected || !applied) return null;
  const minutes = (applied.getTime() - detected.getTime()) / 60000;
  if (minutes < 0) return null;
  return Math.round(minutes * 10) / 10;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1];
  const right = sorted[mid];
  if (left === undefined || right === undefined) return null;
  return (left + right) / 2;
}

function addDays(dateKey: string, delta: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) + delta));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayLabel(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1, 12));
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  }).formatToParts(utc);
  const monthLabel = parts.find((p) => p.type === "month")?.value ?? "";
  const dayLabelValue = parts.find((p) => p.type === "day")?.value ?? "";
  return `${monthLabel} ${dayLabelValue}`;
}

function kindLabel(kind: string | null): string {
  if (kind && KIND_LABELS[kind]) return KIND_LABELS[kind];
  const text = (kind || "").replace(/_/g, " ").trim();
  return text ? text[0]!.toUpperCase() + text.slice(1) : "Item";
}

export function windowStartUtcIso(now: Date): string {
  return new Date(now.getTime() - DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export function buildMetricsSnapshot(
  rawJobs: JobRow[],
  rawAttention: AttentionRow[],
  now: Date = new Date(),
): MetricsSnapshot {
  const today = ptDateKey(now);
  const jobs = rawJobs.filter((job) => !isBackfillParked(job));
  const attentionRows = rawAttention.filter(
    (item) => item.source !== "backfill_parked" && !isParkedAmazonAttention(item),
  );

  const days = Array.from({ length: DAYS }, (_, index) => addDays(today, index - (DAYS - 1)));
  const dailyMap = new Map<string, { submitted: number; skipped: number; failed: number }>();
  for (const day of days) {
    dailyMap.set(day, { submitted: 0, skipped: 0, failed: 0 });
  }
  const windowStart = days[0] ?? today;

  for (const job of jobs) {
    const status = job.status;
    if (status !== "submitted" && status !== "skipped" && status !== "failed") continue;
    const time = eventTime(job);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < windowStart || day > today) continue;
    const bucket = dailyMap.get(day);
    if (bucket) bucket[status] += 1;
  }

  const daily: DailyBucket[] = days.map((day) => {
    const counts = dailyMap.get(day) ?? { submitted: 0, skipped: 0, failed: 0 };
    return {
      date: day,
      label: dayLabel(day),
      submitted: counts.submitted,
      skipped: counts.skipped,
      failed: counts.failed,
    };
  });

  const todayCounts = dailyMap.get(today) ?? { submitted: 0, skipped: 0, failed: 0 };
  const last7 = days.slice(-7);
  const submitted7d = last7.reduce((sum, day) => sum + (dailyMap.get(day)?.submitted ?? 0), 0);

  const latencies: number[] = [];
  const latencyCounts = new Map<string, number>(LATENCY_BUCKETS.map((bucket) => [bucket.id, 0]));
  const laneMap = new Map<
    string,
    { submitted: number; skipped: number; failed: number; latencies: number[] }
  >();

  function laneStats(lane: string) {
    const existing = laneMap.get(lane);
    if (existing) return existing;
    const created = { submitted: 0, skipped: 0, failed: 0, latencies: [] as number[] };
    laneMap.set(lane, created);
    return created;
  }

  for (const job of jobs) {
    const status = job.status;
    if (status !== "submitted" && status !== "skipped" && status !== "failed") continue;
    const time = eventTime(job);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < windowStart || day > today) continue;
    const stats = laneStats(laneOf(job));
    stats[status] += 1;
  }

  for (const job of jobs) {
    if (job.status !== "submitted") continue;
    const applied = parseTs(job.applied_at);
    if (!applied) continue;
    const day = ptDateKey(applied);
    if (day < windowStart || day > today) continue;
    const latency = latencyMin(job);
    if (latency !== null) {
      latencies.push(latency);
      const bucketId = latencyBucketId(latency);
      latencyCounts.set(bucketId, (latencyCounts.get(bucketId) ?? 0) + 1);
      laneStats(laneOf(job)).latencies.push(latency);
    }
  }
  const medianLatency = latencies.length ? Math.round((median(latencies) ?? 0) * 10) / 10 : -1;

  const lanes: LaneBucket[] = [...laneMap.entries()]
    .map(([lane, stats]) => ({
      lane,
      label: laneLabel(lane),
      submitted: stats.submitted,
      skipped: stats.skipped,
      failed: stats.failed,
      median_latency_min: stats.latencies.length
        ? Math.round((median(stats.latencies) ?? 0) * 10) / 10
        : -1,
    }))
    .sort((a, b) => {
      const left = LANE_ORDER.indexOf(a.lane);
      const right = LANE_ORDER.indexOf(b.lane);
      const leftRank = left === -1 ? LANE_ORDER.length : left;
      const rightRank = right === -1 ? LANE_ORDER.length : right;
      return leftRank - rightRank || a.label.localeCompare(b.label);
    });

  const latency_buckets: LatencyBucket[] = LATENCY_BUCKETS.map((bucket) => ({
    id: bucket.id,
    label: bucket.label,
    count: latencyCounts.get(bucket.id) ?? 0,
  }));

  const reasonCounts = new Map<string, number>();
  for (const job of jobs) {
    if (job.status !== "skipped" && job.status !== "failed") continue;
    const time = eventTime(job);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < windowStart || day > today) continue;
    const reason = bucketSkipReason(job);
    reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
  }
  const skipReasons: SkipReason[] = BUCKET_ORDER.filter((reason) => reasonCounts.get(reason)).map((reason) => ({
    reason,
    count: reasonCounts.get(reason) ?? 0,
  }));
  skipReasons.sort((a, b) => b.count - a.count || BUCKET_ORDER.indexOf(a.reason) - BUCKET_ORDER.indexOf(b.reason));

  const live = jobs.filter((job) => !isBackfill(job));
  live.sort((a, b) => {
    const left = latestTime(a)?.getTime() ?? 0;
    const right = latestTime(b)?.getTime() ?? 0;
    return right - left;
  });

  const recentJobs: RecentJob[] = live.slice(0, RECENT_LIMIT).map((job) => {
    const detected = parseTs(job.detected_at);
    const submitted = job.status === "submitted" ? parseTs(job.applied_at) : null;
    const updated = parseTs(job.updated_at);
    const dates = [detected, submitted, updated]
      .filter((value): value is Date => Boolean(value))
      .map((value) => ptDateKey(value));
    const status = job.status || "";
    let reason = "";
    if (status === "skipped" || status === "failed" || status === "held") {
      reason = `${bucketSkipReason(job)}: ${shortReason(job, 150)}`;
    } else {
      reason = shortReason(job, 120);
    }
    const latency = status === "submitted" ? latencyMin(job) : null;
    return {
      company: clean(job.company || "", 60),
      title: clean(job.title || "", 90),
      status,
      ats: job.ats || "",
      location: clean(job.location || "", 60),
      lane: laneOf(job),
      detected_pt: fmtPt(detected),
      submitted_pt: fmtPt(submitted),
      updated_pt: fmtPt(updated),
      latency_min: latency ?? -1,
      reason,
      url: job.apply_url || "",
      is_today: dates.includes(today),
    };
  });

  const attentionItems: AttentionItem[] = attentionRows.map((item) => {
    const company = (item.company || "").trim();
    const kind = kindLabel(item.kind);
    const title = company ? `${company}: ${kind}` : kind;
    const summary = item.question || item.summary || "";
    return {
      id: item.id || "",
      kind: item.kind || "",
      title: clean(title, 90),
      summary: clean(summary, 320),
      created_pt: fmtPt(parseTs(item.updated_at)),
    };
  });

  return {
    updated_at_pt: fmtPt(now, true),
    today_date_pt: today,
    kpis: {
      submitted_today: todayCounts.submitted,
      skipped_today: todayCounts.skipped,
      failed_today: todayCounts.failed,
      submitted_7d: submitted7d,
      median_latency_min: medianLatency,
      open_attention_count: attentionItems.length,
    },
    daily,
    skip_reasons: skipReasons,
    lanes,
    latency_buckets,
    recent_jobs: recentJobs,
    attention_items: attentionItems,
    source: "live",
  };
}
