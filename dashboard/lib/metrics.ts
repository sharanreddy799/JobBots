import { dedupeNeeds, isHiddenNeed, needTitle, plainAsk, plainDue, roleFromQuestion } from "./plain-ask";
import type {
  AttentionItem,
  AttentionRow,
  DailyBucket,
  JobRow,
  LaneBucket,
  EarlySignal,
  LatencyBucket,
  MetricsQuery,
  MetricsRange,
  MetricsSnapshot,
  RecentJob,
  SkipReason,
} from "./types";

export const PT_TIME_ZONE = "America/Los_Angeles";
export const DAYS = 14;
export const RECENT_LIMIT = 40;
export const SIGNAL_WINDOW_MS = 15 * 60 * 1000;

export const RANGE_DAYS: Record<Exclude<MetricsRange, "all">, number> = {
  "7d": 7,
  "14d": 14,
  "30d": 30,
  "90d": 90,
};

export const TRACTION_KINDS = [
  "recruiter_email",
  "interview_reminder",
  "interview",
  "phone_screen",
  "assessment",
  "offer",
] as const;

const TRACTION_KIND_SET = new Set<string>(TRACTION_KINDS);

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

export function isExcludedAttention(item: AttentionRow): boolean {
  return item.source === "backfill_parked" || isParkedAmazonAttention(item) || isHiddenNeed(item);
}

export function isOpenAttention(item: AttentionRow): boolean {
  return item.status === "open" && item.needs_sai === true && !isExcludedAttention(item);
}

export function isTractionAttention(item: AttentionRow): boolean {
  const kind = (item.kind || "").trim();
  if (!TRACTION_KIND_SET.has(kind)) return false;
  if ((item.status || "").trim().toLowerCase() === "dismissed") return false;
  return !isExcludedAttention(item);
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

function minutesBetween(start: Date | null, end: Date | null): number | null {
  if (!start || !end) return null;
  const minutes = (end.getTime() - start.getTime()) / 60000;
  if (minutes < 0) return null;
  return Math.round(minutes * 10) / 10;
}

export function postToApplyMin(job: JobRow): number | null {
  return minutesBetween(parseTs(job.posted_at), parseTs(job.applied_at));
}

function clockParts(date: Date, timeZone: string): { hour: string; minute: string; second: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { hour: read("hour"), minute: read("minute"), second: read("second") };
}

function isMidnight(date: Date, timeZone: string): boolean {
  const parts = clockParts(date, timeZone);
  return parts.hour === "00" && parts.minute === "00" && parts.second === "00";
}

export function postedPrecision(job: JobRow): "exact" | "day" | null {
  if (!job.posted_at) return null;
  const raw = (job.posted_at_precision || "").trim().toLowerCase();
  if (raw === "exact" || raw === "day") return raw;
  const posted = parseTs(job.posted_at);
  if (!posted) return null;
  if (isMidnight(posted, "UTC") || isMidnight(posted, PT_TIME_ZONE)) return "day";
  return "exact";
}

export type PrimaryLatency = {
  minutes: number;
  source: "post" | "detect";
  precision: "exact" | "day" | null;
  detect_to_apply_min: number | null;
  post_to_apply_min: number | null;
};

export function primaryLatency(job: JobRow): PrimaryLatency | null {
  const post = postToApplyMin(job);
  const detect = latencyMin(job);
  const precision = postedPrecision(job);
  if (post !== null) {
    return {
      minutes: post,
      source: "post",
      precision,
      detect_to_apply_min: detect,
      post_to_apply_min: post,
    };
  }
  if (detect !== null) {
    return {
      minutes: detect,
      source: "detect",
      precision,
      detect_to_apply_min: detect,
      post_to_apply_min: null,
    };
  }
  return null;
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

function weeklyBuckets(days: DailyBucket[]): DailyBucket[] {
  const out: DailyBucket[] = [];
  for (let index = 0; index < days.length; index += 7) {
    const slice = days.slice(index, index + 7);
    const first = slice[0];
    const last = slice[slice.length - 1];
    if (!first || !last) continue;
    out.push({
      date: first.date,
      label: first.label,
      submitted: slice.reduce((sum, day) => sum + day.submitted, 0),
      skipped: slice.reduce((sum, day) => sum + day.skipped, 0),
      failed: slice.reduce((sum, day) => sum + day.failed, 0),
      traction: slice.reduce((sum, day) => sum + day.traction, 0),
    });
  }
  return out;
}

function linkedAttentionJob(item: AttentionRow, jobs: JobRow[]): JobRow | undefined {
  const fingerprints = new Set(item.job_fingerprints || []);
  const ids = new Set(item.job_ids || []);
  return jobs.find(
    (job) =>
      fingerprints.has(job.fingerprint) ||
      ids.has(job.fingerprint) ||
      (job.job_id ? ids.has(job.job_id) : false),
  );
}

export function parseRange(value: string | null | undefined): MetricsRange {
  if (value === "7d" || value === "14d" || value === "30d" || value === "90d" || value === "all") {
    return value;
  }
  return "14d";
}

export function rangeDayCount(range: MetricsRange, jobs: JobRow[], today: string): number {
  if (range !== "all") return RANGE_DAYS[range];
  let earliest = today;
  for (const job of jobs) {
    const time = latestTime(job) || parseTs(job.detected_at);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < earliest) earliest = day;
  }
  let count = 1;
  let cursor = earliest;
  while (cursor < today && count < 800) {
    cursor = addDays(cursor, 1);
    count += 1;
  }
  return count;
}

export function windowStartUtcIso(now: Date, days = DAYS): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

function signalTime(job: JobRow): Date | null {
  return latestTime(job) || parseTs(job.detected_at);
}

export function buildEarlySignal(rawJobs: JobRow[], now: Date = new Date()): EarlySignal {
  const jobs = rawJobs.filter((job) => !isBackfillParked(job));
  const cutoff = now.getTime() - SIGNAL_WINDOW_MS;
  let last: Date | null = null;
  let activeCount = 0;

  for (const job of jobs) {
    const status = job.status || "";
    const stamp = signalTime(job);
    if (stamp && (!last || stamp > last)) last = stamp;
    if (status === "new" || status === "claimed") activeCount += 1;
  }

  const active = jobs.some((job) => {
    const status = job.status || "";
    const detected = parseTs(job.detected_at);
    const updated = parseTs(job.updated_at);
    if (status === "new") return true;
    if (detected && detected.getTime() >= cutoff) return true;
    if (status === "claimed" && updated && updated.getTime() >= cutoff) return true;
    return false;
  });

  return {
    active,
    state: active ? "searching" : "watching",
    last_signal_at_pt: fmtPt(last, true),
    active_count: activeCount,
    recent_15m_count: jobs.filter((job) => {
      const status = job.status || "";
      const detected = parseTs(job.detected_at);
      const updated = parseTs(job.updated_at);
      if (status === "new") return true;
      if (detected && detected.getTime() >= cutoff) return true;
      return status === "claimed" && Boolean(updated && updated.getTime() >= cutoff);
    }).length,
  };
}

export function rangeDisplayLabel(range: MetricsRange): string {
  return range === "all" ? "All" : range;
}

export function filterScopeHint(query: Pick<MetricsQuery, "lane" | "ats" | "q"> = {}): string {
  const parts: string[] = [];
  const lane = (query.lane || "all").trim().toLowerCase();
  const ats = (query.ats || "all").trim().toLowerCase();
  const needle = (query.q || "").trim();
  if (lane && lane !== "all") parts.push(laneLabel(lane));
  if (ats && ats !== "all") parts.push(ats);
  if (needle) parts.push(`"${needle}"`);
  return parts.length ? `Filtered to ${parts.join(" · ")}` : "";
}

export function submittedKpiDisplay(
  snapshot: MetricsSnapshot,
  query: MetricsQuery = {},
): { label: string; value: string; tip: string } {
  const range = snapshot.range;
  const count = snapshot.kpis.submitted_in_range;
  const windowLabel = range === "all" ? "all history" : `the last ${range}`;
  const hint = filterScopeHint(query);
  return {
    label: `Submitted · ${rangeDisplayLabel(range)}`,
    value: String(count),
    tip: [`${count} submitted in ${windowLabel}`, hint].filter(Boolean).join(" · "),
  };
}

export function matchesScope(job: JobRow, query: MetricsQuery): boolean {
  const lane = (query.lane || "all").toLowerCase();
  const ats = (query.ats || "all").toLowerCase();
  const needle = (query.q || "").trim().toLowerCase();
  if (lane !== "all" && laneOf(job) !== lane) return false;
  if (ats !== "all" && (job.ats || "").toLowerCase() !== ats) return false;
  if (!needle) return true;
  return [job.company, job.title, job.ats, job.notes, job.location, job.status, laneOf(job)]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function matchesFeed(
  job: RecentJob,
  query: MetricsQuery,
): boolean {
  const status = (query.status || "all").toLowerCase();
  const lane = (query.lane || "all").toLowerCase();
  const ats = (query.ats || "all").toLowerCase();
  const needle = (query.q || "").trim().toLowerCase();
  if (status === "today" && !job.is_today) return false;
  if (status === "submitted" && job.status !== "submitted") return false;
  if (status === "skipped" && job.status !== "skipped") return false;
  if (status === "failed" && job.status !== "failed" && job.status !== "held") return false;
  if (status !== "all" && status !== "today" && status !== "submitted" && status !== "skipped" && status !== "failed") {
    if (job.status !== status) return false;
  }
  if (lane !== "all" && job.lane !== lane) return false;
  if (ats !== "all" && (job.ats || "").toLowerCase() !== ats) return false;
  if (!needle) return true;
  return [job.company, job.title, job.ats, job.reason, job.location, job.status, job.lane]
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

export function buildMetricsSnapshot(
  rawJobs: JobRow[],
  rawAttention: AttentionRow[],
  now: Date = new Date(),
  query: MetricsQuery = {},
): MetricsSnapshot {
  const today = ptDateKey(now);
  const range = parseRange(query.range);
  const jobs = rawJobs.filter((job) => !isBackfillParked(job));
  const scopedJobs = jobs.filter((job) => matchesScope(job, query));
  const attentionRows = rawAttention.filter((item) => !isExcludedAttention(item));

  const dayCount = rangeDayCount(range, jobs, today);
  const days = Array.from({ length: dayCount }, (_, index) => addDays(today, index - (dayCount - 1)));
  const dailyMap = new Map<string, { submitted: number; skipped: number; failed: number; traction: number }>();
  for (const day of days) {
    dailyMap.set(day, { submitted: 0, skipped: 0, failed: 0, traction: 0 });
  }
  const windowStart = days[0] ?? today;

  for (const job of scopedJobs) {
    const status = job.status;
    if (status !== "submitted" && status !== "skipped" && status !== "failed") continue;
    const time = eventTime(job);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < windowStart || day > today) continue;
    const bucket = dailyMap.get(day);
    if (bucket) bucket[status] += 1;
  }

  for (const item of attentionRows) {
    if (!isTractionAttention(item)) continue;
    const time = parseTs(item.updated_at);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < windowStart || day > today) continue;
    const bucket = dailyMap.get(day);
    if (bucket) bucket.traction += 1;
  }

  const dailyDays: DailyBucket[] = days.map((day) => {
    const counts = dailyMap.get(day) ?? { submitted: 0, skipped: 0, failed: 0, traction: 0 };
    return {
      date: day,
      label: dayLabel(day),
      submitted: counts.submitted,
      skipped: counts.skipped,
      failed: counts.failed,
      traction: counts.traction,
    };
  });
  const appliedInRange = dailyDays.reduce((sum, day) => sum + day.submitted, 0);
  const tractionInRange = dailyDays.reduce((sum, day) => sum + day.traction, 0);
  const daily: DailyBucket[] =
    range === "all" && dailyDays.length > 90
      ? weeklyBuckets(dailyDays)
      : dailyDays;

  const todayCounts = dailyMap.get(today) ?? { submitted: 0, skipped: 0, failed: 0, traction: 0 };
  const last7 = Array.from({ length: 7 }, (_, index) => addDays(today, index - 6));
  const submitted7d = last7.reduce((sum, day) => sum + (dailyMap.get(day)?.submitted ?? 0), 0);
  const submittedInRange = appliedInRange;

  const latencies: number[] = [];
  const detectLatencies: number[] = [];
  const exactPostLatencies: number[] = [];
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

  for (const job of scopedJobs) {
    const status = job.status;
    if (status !== "submitted" && status !== "skipped" && status !== "failed") continue;
    const time = eventTime(job);
    if (!time) continue;
    const day = ptDateKey(time);
    if (day < windowStart || day > today) continue;
    const stats = laneStats(laneOf(job));
    stats[status] += 1;
  }

  for (const job of scopedJobs) {
    if (job.status !== "submitted") continue;
    const applied = parseTs(job.applied_at);
    if (!applied) continue;
    const day = ptDateKey(applied);
    if (day < windowStart || day > today) continue;
    const primary = primaryLatency(job);
    const detect = latencyMin(job);
    if (detect !== null) detectLatencies.push(detect);
    if (primary?.source === "post" && primary.precision === "exact") {
      exactPostLatencies.push(primary.minutes);
    }
    if (primary) {
      latencies.push(primary.minutes);
      const bucketId = latencyBucketId(primary.minutes);
      latencyCounts.set(bucketId, (latencyCounts.get(bucketId) ?? 0) + 1);
      laneStats(laneOf(job)).latencies.push(primary.minutes);
    }
  }
  const medianLatency = latencies.length ? Math.round((median(latencies) ?? 0) * 10) / 10 : -1;
  const medianDetectLatency = detectLatencies.length
    ? Math.round((median(detectLatencies) ?? 0) * 10) / 10
    : -1;
  const medianExactPostLatency = exactPostLatencies.length
    ? Math.round((median(exactPostLatencies) ?? 0) * 10) / 10
    : -1;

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
  for (const job of scopedJobs) {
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

  const live = jobs.filter((job) => {
    if (isBackfill(job)) return false;
    if (range === "all") return true;
    const time = latestTime(job);
    if (!time) return false;
    const day = ptDateKey(time);
    return day >= windowStart && day <= today;
  });
  live.sort((a, b) => {
    const left = latestTime(a)?.getTime() ?? 0;
    const right = latestTime(b)?.getTime() ?? 0;
    return right - left;
  });

  const mappedJobs: RecentJob[] = live.map((job) => {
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
    const primary = status === "submitted" ? primaryLatency(job) : null;
    const posted = parseTs(job.posted_at);
    return {
      company: clean(job.company || "", 60),
      title: clean(job.title || "", 90),
      status,
      ats: job.ats || "",
      location: clean(job.location || "", 60),
      lane: laneOf(job),
      detected_pt: fmtPt(detected),
      posted_pt: fmtPt(posted),
      submitted_pt: fmtPt(submitted),
      updated_pt: fmtPt(updated),
      latency_min: primary?.minutes ?? -1,
      latency_source: primary?.source ?? "none",
      post_to_apply_min: primary?.post_to_apply_min ?? null,
      detect_to_apply_min: primary?.detect_to_apply_min ?? (status === "submitted" ? latencyMin(job) : null),
      posted_precision: postedPrecision(job),
      reason,
      url: job.apply_url || "",
      is_today: dates.includes(today),
    };
  });

  const ats_options = [...new Set(mappedJobs.map((job) => job.ats).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
  const filteredJobs = mappedJobs.filter((job) => matchesFeed(job, query));
  const pageSize = Math.max(1, Math.min(query.pageSize ?? RECENT_LIMIT, 100));
  const total = filteredJobs.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, query.page ?? 1), totalPages);
  const recentJobs = filteredJobs.slice((page - 1) * pageSize, page * pageSize);

  const attentionItems: AttentionItem[] = dedupeNeeds(
    attentionRows.filter(isOpenAttention).map((item) => {
      const job = linkedAttentionJob(item, rawJobs);
      const company = (item.company || job?.company || "").trim();
      const role = (job?.title || roleFromQuestion(item.question, company) || "").trim();
      const ask = plainAsk(item);
      return {
        id: item.id || "",
        kind: item.kind || "",
        title: clean(needTitle(company, role), 90),
        summary: clean(ask, 140),
        created_pt: fmtPt(parseTs(item.updated_at)),
        company: clean(company, 60),
        role: clean(role, 90),
        due: plainDue(item),
        url: job?.apply_url || "",
        jobKey: (item.job_fingerprints || [])[0] || (item.job_ids || [])[0] || item.id || "",
        ask,
        updated_at: item.updated_at || "",
      };
    }),
  ).map((item) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
    summary: item.summary,
    created_pt: item.created_pt,
    company: item.company,
    role: item.role,
    due: item.due,
    url: item.url,
  }));

  return {
    updated_at_pt: fmtPt(now, true),
    today_date_pt: today,
    range,
    kpis: {
      submitted_today: todayCounts.submitted,
      skipped_today: todayCounts.skipped,
      failed_today: todayCounts.failed,
      submitted_7d: submitted7d,
      submitted_in_range: submittedInRange,
      median_latency_min: medianLatency,
      median_detect_latency_min: medianDetectLatency,
      median_exact_post_latency_min: medianExactPostLatency,
      open_attention_count: attentionItems.length,
    },
    daily,
    applied_in_range: appliedInRange,
    traction_in_range: tractionInRange,
    skip_reasons: skipReasons,
    lanes,
    latency_buckets,
    recent_jobs: recentJobs,
    attention_items: attentionItems,
    feed: {
      page,
      page_size: pageSize,
      total,
      total_pages: totalPages,
    },
    ats_options,
    early_signal: buildEarlySignal(rawJobs, now),
    source: "live",
  };
}
