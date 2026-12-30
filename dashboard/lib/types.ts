export type JobStatus = "new" | "claimed" | "submitted" | "held" | "skipped" | "failed" | string;

export type JobRow = {
  fingerprint: string;
  job_id?: string | null;
  company: string | null;
  title: string | null;
  status: JobStatus | null;
  ats: string | null;
  location: string | null;
  detected_at: string | null;
  applied_at: string | null;
  updated_at: string | null;
  posted_at: string | null;
  posted_at_precision?: string | null;
  owner: string | null;
  notes: string | null;
  apply_url: string | null;
};

export type AttentionRow = {
  id: string;
  kind: string | null;
  company: string | null;
  summary: string | null;
  question: string | null;
  status: string | null;
  needs_sai: boolean | null;
  source: string | null;
  resume_state: string | null;
  updated_at: string | null;
  plain_ask?: string | null;
  job_ids?: string[] | null;
  job_fingerprints?: string[] | null;
};

export type DailyBucket = {
  date: string;
  label: string;
  submitted: number;
  skipped: number;
  failed: number;
  traction: number;
};

export type SkipReason = {
  reason: string;
  count: number;
};

export type LaneBucket = {
  lane: string;
  label: string;
  submitted: number;
  skipped: number;
  failed: number;
  median_latency_min: number;
};

export type LatencyBucket = {
  id: string;
  label: string;
  count: number;
};

export type RecentJob = {
  company: string;
  title: string;
  status: string;
  ats: string;
  location: string;
  lane: string;
  detected_pt: string;
  posted_pt: string;
  submitted_pt: string;
  updated_pt: string;
  latency_min: number;
  latency_source: "post" | "detect" | "none";
  post_to_apply_min: number | null;
  detect_to_apply_min: number | null;
  posted_precision: "exact" | "day" | null;
  reason: string;
  url: string;
  is_today: boolean;
};

export type AttentionItem = {
  id: string;
  kind: string;
  title: string;
  summary: string;
  created_pt: string;
  company?: string;
  role?: string;
  due?: string;
  url?: string;
};

export type MetricsKpis = {
  submitted_today: number;
  skipped_today: number;
  failed_today: number;
  submitted_7d: number;
  submitted_in_range: number;
  median_latency_min: number;
  median_detect_latency_min: number;
  median_exact_post_latency_min: number;
  open_attention_count: number;
};

export type MetricsRange = "7d" | "14d" | "30d" | "90d" | "all";

export type EarlySignal = {
  active: boolean;
  state: "searching" | "watching";
  last_signal_at_pt: string;
  active_count: number;
  recent_15m_count: number;
};

export type FeedPage = {
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
};

export type MetricsQuery = {
  range?: MetricsRange;
  page?: number;
  pageSize?: number;
  status?: string;
  lane?: string;
  ats?: string;
  q?: string;
};

export type MetricsSnapshot = {
  updated_at_pt: string;
  today_date_pt: string;
  range: MetricsRange;
  kpis: MetricsKpis;
  daily: DailyBucket[];
  applied_in_range: number;
  traction_in_range: number;
  skip_reasons: SkipReason[];
  lanes: LaneBucket[];
  latency_buckets: LatencyBucket[];
  recent_jobs: RecentJob[];
  attention_items: AttentionItem[];
  feed: FeedPage;
  ats_options: string[];
  early_signal: EarlySignal;
  source?: "live" | "fixture";
};

export type MetricsError = {
  error: string;
  code: "missing_key" | "upstream" | "unknown";
};
