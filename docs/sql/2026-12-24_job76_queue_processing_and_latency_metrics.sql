-- JOB-76 queue processing + go-live->application latency metrics (2026-12-24 CT)
-- Does NOT touch the 280 parked backfill holds (attention_items.source='backfill_parked') or their jobs rows.
-- No cron, no pollers: every queue is maintained by triggers and drained by explicit claim calls on events.

-- ============================================================
-- 1) JobOps request queue (durable FIFO, claim-based)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.jobops_request_queue (
  id            bigserial PRIMARY KEY,            -- FIFO order
  enqueued_at   timestamptz NOT NULL DEFAULT now(),
  requested_by  text,
  source        text,                             -- e.g. sai_chat, system_observer, gmail_trigger, webhook, bot
  kind          text NOT NULL DEFAULT 'request',
  priority      integer NOT NULL DEFAULT 0,       -- higher first; FIFO by id within the same priority
  request_text  text,
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key    text,
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','claimed','done','failed','cancelled')),
  claimed_by    text,
  claimed_at    timestamptz,
  claim_count   integer NOT NULL DEFAULT 0,
  finished_at   timestamptz,
  result        text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS jobops_request_queue_dedupe_open
  ON public.jobops_request_queue (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('queued','claimed');
CREATE INDEX IF NOT EXISTS jobops_request_queue_pick
  ON public.jobops_request_queue (status, priority DESC, id);

ALTER TABLE public.jobops_request_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.jobops_request_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.jobops_request_queue TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.jobops_request_queue_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.enqueue_jobops_request(
  p_kind text,
  p_request_text text,
  p_source text DEFAULT NULL,
  p_requested_by text DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_priority integer DEFAULT 0,
  p_dedupe_key text DEFAULT NULL
) RETURNS SETOF public.jobops_request_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE v_id bigint;
BEGIN
  IF p_dedupe_key IS NOT NULL THEN
    SELECT id INTO v_id FROM public.jobops_request_queue
     WHERE dedupe_key = p_dedupe_key AND status IN ('queued','claimed') LIMIT 1;
    IF v_id IS NOT NULL THEN
      RETURN QUERY SELECT * FROM public.jobops_request_queue WHERE id = v_id;
      RETURN;
    END IF;
  END IF;
  INSERT INTO public.jobops_request_queue (kind, request_text, source, requested_by, payload, priority, dedupe_key)
  VALUES (coalesce(nullif(trim(p_kind), ''), 'request'), p_request_text, p_source, p_requested_by,
          coalesce(p_payload, '{}'::jsonb), coalesce(p_priority, 0), p_dedupe_key)
  RETURNING id INTO v_id;
  RETURN QUERY SELECT * FROM public.jobops_request_queue WHERE id = v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.claim_jobops_requests(
  p_worker text DEFAULT 'jobops',
  p_limit integer DEFAULT 10,
  p_stale_minutes integer DEFAULT 60
) RETURNS SETOF public.jobops_request_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_lim integer := greatest(1, least(coalesce(p_limit, 10), 100));
  v_stale interval := make_interval(mins => greatest(1, coalesce(p_stale_minutes, 60)));
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT r.id
      FROM public.jobops_request_queue r
     WHERE r.status = 'queued'
        OR (r.status = 'claimed' AND r.claimed_at < now() - v_stale)
     ORDER BY r.priority DESC, r.id ASC
     LIMIT v_lim
     FOR UPDATE SKIP LOCKED
  )
  UPDATE public.jobops_request_queue r
     SET status = 'claimed',
         claimed_by = coalesce(nullif(trim(p_worker), ''), 'jobops'),
         claimed_at = now(),
         claim_count = r.claim_count + 1,
         updated_at = now()
    FROM picked
   WHERE r.id = picked.id
  RETURNING r.*;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.finish_jobops_request(
  p_id bigint,
  p_status text DEFAULT 'done',
  p_result text DEFAULT NULL
) RETURNS SETOF public.jobops_request_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF p_status NOT IN ('done','failed','cancelled','queued') THEN
    RAISE EXCEPTION 'p_status must be done, failed, cancelled, or queued (requeue), got %', p_status;
  END IF;
  RETURN QUERY
  UPDATE public.jobops_request_queue r
     SET status = p_status,
         result = coalesce(p_result, r.result),
         finished_at = CASE WHEN p_status = 'queued' THEN NULL ELSE now() END,
         claimed_by = CASE WHEN p_status = 'queued' THEN NULL ELSE r.claimed_by END,
         claimed_at = CASE WHEN p_status = 'queued' THEN NULL ELSE r.claimed_at END,
         updated_at = now()
   WHERE r.id = p_id
  RETURNING r.*;
END;
$fn$;

-- ============================================================
-- 2) Attention resume queue (ordered ready_to_resume items, lanes claim next)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.attention_resume_queue (
  seq             bigserial PRIMARY KEY,          -- FIFO position; kept when a released item re-enters
  attention_id    text NOT NULL,
  job_fingerprint text NOT NULL,
  lane            text,                           -- jobs.owner at enqueue (NULL = either lane)
  state           text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','claimed','done','removed')),
  enqueued_at     timestamptz NOT NULL DEFAULT now(),
  claimed_by      text,
  claimed_at      timestamptz,
  claim_count     integer NOT NULL DEFAULT 0,
  finished_at     timestamptz,
  finish_status   text,
  removed_reason  text,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attention_id, job_fingerprint)
);
CREATE INDEX IF NOT EXISTS attention_resume_queue_pick ON public.attention_resume_queue (state, seq);
ALTER TABLE public.attention_resume_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attention_resume_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.attention_resume_queue TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.attention_resume_queue_seq_seq TO service_role;

-- Enqueue held jobs linked to a ready_to_resume attention item. Never enqueues parked backfill holds.
CREATE OR REPLACE FUNCTION public.attention_resume_enqueue(p_attention_id text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE v_n integer := 0;
BEGIN
  INSERT INTO public.attention_resume_queue AS q (attention_id, job_fingerprint, lane)
  SELECT a.id, j.fingerprint, lower(j.owner)
    FROM public.attention_items a
    JOIN public.jobs j
      ON j.status = 'held'
     AND public.attention_job_matches(a.job_ids, a.job_fingerprints, j.fingerprint, j.job_id, j.apply_url)
   WHERE a.id = p_attention_id
     AND a.resume_state = 'ready_to_resume'
     AND a.status <> 'dismissed'
     AND a.id <> 'amazon-identity-verification'
     AND coalesce(a.source, '') <> 'backfill_parked'
     AND coalesce(j.notes, '') NOT ILIKE 'backfill:%'
  ON CONFLICT (attention_id, job_fingerprint) DO UPDATE
     SET state = 'queued', lane = EXCLUDED.lane, claimed_by = NULL, claimed_at = NULL,
         removed_reason = NULL, updated_at = now()
   WHERE q.state IN ('removed', 'done', 'claimed');   -- claimed + job held again = released claim, keep seq
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.attention_resume_queue_sync()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF TG_TABLE_NAME = 'attention_items' THEN
    IF coalesce(NEW.source, '') = 'backfill_parked' THEN
      RETURN NEW;   -- historical parked holds are never queued
    END IF;
    IF NEW.resume_state = 'ready_to_resume' THEN
      PERFORM public.attention_resume_enqueue(NEW.id);
    ELSIF NEW.resume_state = 'claimed' THEN
      UPDATE public.attention_resume_queue
         SET state = 'claimed', claimed_by = NEW.claimed_by, claimed_at = coalesce(NEW.claimed_at, now()),
             claim_count = claim_count + CASE WHEN state = 'claimed' THEN 0 ELSE 1 END, updated_at = now()
       WHERE attention_id = NEW.id AND state IN ('queued', 'claimed');
    ELSIF NEW.resume_state = 'completed' THEN
      UPDATE public.attention_resume_queue
         SET state = 'done', finished_at = coalesce(finished_at, now()), updated_at = now()
       WHERE attention_id = NEW.id AND state IN ('queued', 'claimed');
    ELSE
      -- waiting_on_sai, blocked_no_answer, parked, dismissed: not claimable, leave the queue
      UPDATE public.attention_resume_queue
         SET state = 'removed', removed_reason = 'resume_state=' || coalesce(NEW.resume_state, 'null'), updated_at = now()
       WHERE attention_id = NEW.id AND state IN ('queued', 'claimed');
    END IF;
    RETURN NEW;
  END IF;

  -- jobs
  IF coalesce(NEW.notes, '') ILIKE 'backfill:%' THEN
    RETURN NEW;
  END IF;
  IF NEW.status IN ('submitted', 'skipped', 'failed') THEN
    UPDATE public.attention_resume_queue
       SET state = 'done', finished_at = coalesce(finished_at, now()), finish_status = NEW.status, updated_at = now()
     WHERE job_fingerprint = NEW.fingerprint AND state IN ('queued', 'claimed');
  ELSIF NEW.status = 'held' THEN
    -- released claim or newly linked hold: re-enqueue if its attention item is ready
    UPDATE public.attention_resume_queue qq
       SET state = 'queued', claimed_by = NULL, claimed_at = NULL, updated_at = now()
      FROM public.attention_items a
     WHERE qq.job_fingerprint = NEW.fingerprint
       AND qq.state = 'claimed'
       AND a.id = qq.attention_id
       AND a.resume_state = 'ready_to_resume';
    PERFORM public.attention_resume_enqueue(a.id)
       FROM public.attention_items a
      WHERE a.resume_state = 'ready_to_resume'
        AND coalesce(a.source, '') <> 'backfill_parked'
        AND public.attention_job_matches(a.job_ids, a.job_fingerprints, NEW.fingerprint, NEW.job_id, NEW.apply_url);
  ELSIF NEW.status IN ('claimed', 'new') AND (TG_OP = 'INSERT' OR OLD.status = 'held') THEN
    -- claimed directly (not via the resume queue)
    UPDATE public.attention_resume_queue
       SET state = 'claimed', claimed_by = coalesce(lower(NEW.owner), claimed_by), claimed_at = now(),
           claim_count = claim_count + 1, updated_at = now()
     WHERE job_fingerprint = NEW.fingerprint AND state = 'queued';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS attention_items_40_resume_queue ON public.attention_items;
CREATE TRIGGER attention_items_40_resume_queue
AFTER INSERT OR UPDATE ON public.attention_items
FOR EACH ROW EXECUTE FUNCTION public.attention_resume_queue_sync();

DROP TRIGGER IF EXISTS jobs_40_resume_queue ON public.jobs;
CREATE TRIGGER jobs_40_resume_queue
AFTER INSERT OR UPDATE OF status ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.attention_resume_queue_sync();

-- Ordered view of the resume queue (queue position = claim order)
CREATE OR REPLACE VIEW public.v_attention_resume_queue WITH (security_invoker = true) AS
SELECT row_number() OVER (ORDER BY q.seq) AS position,
       q.seq, q.attention_id, q.job_fingerprint, q.lane, q.state,
       q.enqueued_at, q.claimed_by, q.claimed_at, q.claim_count,
       a.company, a.kind, a.question, a.answer_text, a.answered_by, a.resume_state,
       j.title, j.owner, j.ats, j.apply_url, j.status AS job_status,
       round(extract(epoch FROM (now() - q.enqueued_at)) / 60.0, 1) AS waiting_min
  FROM public.attention_resume_queue q
  JOIN public.attention_items a ON a.id = q.attention_id
  LEFT JOIN public.jobs j ON j.fingerprint = q.job_fingerprint
 WHERE q.state = 'queued'
   AND a.resume_state = 'ready_to_resume'
   AND coalesce(a.source, '') <> 'backfill_parked';
REVOKE ALL ON public.v_attention_resume_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_attention_resume_queue TO service_role;

-- Lane claim: next queued item(s) in FIFO order, restricted to the lane. Same signature/result as before.
CREATE OR REPLACE FUNCTION public.claim_attention_resume(p_lane text, p_limit integer DEFAULT 5, p_stale_minutes integer DEFAULT 30)
 RETURNS TABLE(attention_id text, company text, kind text, question text, answer_text text, answered_by text, answered_at timestamp with time zone, answer_source text, summary text, job_fingerprint text, job_id text, title text, owner text, ats text, apply_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_lane text := lower(trim(coalesce(p_lane, '')));
  v_lim integer := greatest(1, least(coalesce(p_limit, 5), 50));
  v_stale interval := make_interval(mins => greatest(1, coalesce(p_stale_minutes, 30)));
  v_cand record;
BEGIN
  IF v_lane NOT IN ('tsenta', 'applyengine') THEN
    RAISE EXCEPTION 'p_lane must be tsenta or applyengine, got: %', p_lane;
  END IF;

  PERFORM set_config('app.in_claim_attention_resume', 'on', true);

  -- Safety net: any ready item not yet queued (should not happen; trigger enqueues) joins the tail. Never parked backfill.
  PERFORM public.attention_resume_enqueue(a.id)
     FROM public.attention_items a
    WHERE a.resume_state = 'ready_to_resume'
      AND coalesce(a.source, '') <> 'backfill_parked'
      AND NOT EXISTS (SELECT 1 FROM public.attention_resume_queue qq
                       WHERE qq.attention_id = a.id AND qq.state IN ('queued', 'claimed'));

  FOR v_cand IN
    SELECT
      a.id AS a_id,
      j.fingerprint AS j_fp,
      qq.seq AS q_seq
    FROM public.attention_resume_queue qq
    JOIN public.attention_items a ON a.id = qq.attention_id
    JOIN public.jobs j
      ON j.fingerprint = qq.job_fingerprint
     AND j.status = 'held'
    WHERE a.id <> 'amazon-identity-verification'
      AND a.status <> 'dismissed'
      AND coalesce(a.source, '') <> 'backfill_parked'
      AND (
        (qq.state = 'queued' AND a.resume_state = 'ready_to_resume')
        OR (qq.state = 'claimed' AND qq.claimed_at < now() - v_stale
            AND a.resume_state IN ('claimed', 'ready_to_resume'))
        OR (a.resume_state = 'claimed' AND a.claimed_at < now() - v_stale AND qq.state IN ('queued', 'claimed'))
      )
      AND (j.owner IS NULL OR lower(j.owner) = v_lane)
    ORDER BY qq.seq ASC
    LIMIT v_lim
    FOR UPDATE OF qq, a, j SKIP LOCKED
  LOOP
    UPDATE public.attention_resume_queue AS qq
    SET state = 'claimed',
        claimed_by = v_lane,
        claimed_at = now(),
        claim_count = qq.claim_count + 1,
        updated_at = now()
    WHERE qq.seq = v_cand.q_seq;

    UPDATE public.attention_items AS a
    SET resume_state = 'claimed',
        claimed_by = v_lane,
        claimed_at = now(),
        updated_at = now()
    WHERE a.id = v_cand.a_id;

    UPDATE public.jobs AS j
    SET status = 'claimed',
        owner = coalesce(j.owner, v_lane),
        notes = coalesce(j.notes, '') || format(' | Resumed by %s from attention_items:%s at %s', v_lane, v_cand.a_id, to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')),
        updated_at = now()
    WHERE j.fingerprint = v_cand.j_fp;

    PERFORM public.log_attention_outcome(
      v_cand.a_id, v_cand.j_fp, 'claimed_via_rpc', 'claimed', v_lane,
      format('Claimed via claim_attention_resume by %s (resume queue seq %s)', v_lane, v_cand.q_seq)
    );

    RETURN QUERY
    SELECT
      a.id,
      coalesce(a.company, j.company),
      a.kind,
      a.question,
      a.answer_text,
      a.answered_by,
      a.answered_at,
      a.answer_source,
      a.summary,
      j.fingerprint,
      j.job_id,
      j.title,
      j.owner,
      j.ats,
      j.apply_url
    FROM public.attention_items a
    JOIN public.jobs j ON j.fingerprint = v_cand.j_fp
    WHERE a.id = v_cand.a_id;
  END LOOP;
END;
$function$;

-- ============================================================
-- 3) Latency metrics: job go-live/posting -> application submission
-- ============================================================
-- Optional precision recorded by writers on the jobs row (exact|day|date|minute|last_updated|unverified|none|unknown).
-- Adding a nullable column does not rewrite rows or fire row triggers.
ALTER TABLE public.jobs ADD COLUMN IF NOT EXISTS posted_at_precision text;

CREATE TABLE IF NOT EXISTS public.job_latency_metrics (
  job_fingerprint   text PRIMARY KEY,
  company           text,
  title             text,
  ats               text,
  owner             text,
  posted_at         timestamptz,
  posted_at_precision text,
  precision_source  text,             -- jobs.posted_at_precision | tracker_or_earlysignal | unknown
  detected_at       timestamptz,
  applied_at        timestamptz,
  submitted_seen_at timestamptz,      -- when the row was seen as submitted by the trigger (NULL for seeded history)
  latency_post_to_apply_min   numeric,
  latency_detect_to_apply_min numeric,
  post_to_apply_status   text,        -- computed | unknown_no_posted_at | unknown_precision_not_exact | unknown_no_applied_at | invalid_posted_after_applied
  detect_to_apply_status text,        -- computed | unknown_no_detected_at | unknown_no_applied_at | invalid_detected_after_applied
  recorded_by       text NOT NULL DEFAULT 'trigger',  -- trigger | history_seed_readonly
  is_test           boolean NOT NULL DEFAULT false,
  computed_at       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.job_latency_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_latency_metrics FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.job_latency_metrics TO service_role;

-- Pure computation from the values given; never invents timestamps.
CREATE OR REPLACE FUNCTION public.record_job_latency(
  p_fp text, p_company text, p_title text, p_ats text, p_owner text,
  p_posted timestamptz, p_precision text, p_precision_source text,
  p_detected timestamptz, p_applied timestamptz, p_submitted_seen timestamptz,
  p_recorded_by text, p_is_test boolean
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_prec text := lower(nullif(trim(coalesce(p_precision, '')), ''));
  v_post numeric; v_det numeric; v_ps text; v_ds text;
BEGIN
  IF p_applied IS NULL THEN
    v_ps := 'unknown_no_applied_at';
  ELSIF p_posted IS NULL THEN
    v_ps := 'unknown_no_posted_at';
  ELSIF v_prec IS DISTINCT FROM 'exact' THEN
    v_ps := 'unknown_precision_not_exact';
  ELSIF p_posted > p_applied THEN
    v_ps := 'invalid_posted_after_applied';
  ELSE
    v_ps := 'computed';
    v_post := round((extract(epoch FROM (p_applied - p_posted)) / 60.0)::numeric, 1);
  END IF;

  IF p_applied IS NULL THEN
    v_ds := 'unknown_no_applied_at';
  ELSIF p_detected IS NULL THEN
    v_ds := 'unknown_no_detected_at';
  ELSIF p_detected > p_applied THEN
    v_ds := 'invalid_detected_after_applied';
  ELSE
    v_ds := 'computed';
    v_det := round((extract(epoch FROM (p_applied - p_detected)) / 60.0)::numeric, 1);
  END IF;

  INSERT INTO public.job_latency_metrics AS m (
    job_fingerprint, company, title, ats, owner, posted_at, posted_at_precision, precision_source,
    detected_at, applied_at, submitted_seen_at, latency_post_to_apply_min, latency_detect_to_apply_min,
    post_to_apply_status, detect_to_apply_status, recorded_by, is_test, computed_at)
  VALUES (p_fp, p_company, p_title, p_ats, p_owner, p_posted, v_prec, p_precision_source,
    p_detected, p_applied, p_submitted_seen, v_post, v_det, v_ps, v_ds, p_recorded_by, coalesce(p_is_test, false), now())
  ON CONFLICT (job_fingerprint) DO UPDATE SET
    company = EXCLUDED.company, title = EXCLUDED.title, ats = EXCLUDED.ats, owner = EXCLUDED.owner,
    posted_at = EXCLUDED.posted_at,
    posted_at_precision = coalesce(EXCLUDED.posted_at_precision, m.posted_at_precision),
    precision_source = CASE WHEN EXCLUDED.posted_at_precision IS NULL AND m.posted_at_precision IS NOT NULL
                            THEN m.precision_source ELSE EXCLUDED.precision_source END,
    detected_at = EXCLUDED.detected_at,
    applied_at = coalesce(m.applied_at, EXCLUDED.applied_at),   -- never overwrite a recorded applied_at
    submitted_seen_at = coalesce(m.submitted_seen_at, EXCLUDED.submitted_seen_at),
    recorded_by = CASE WHEN m.recorded_by = 'trigger' THEN 'trigger' ELSE EXCLUDED.recorded_by END,
    is_test = EXCLUDED.is_test,
    computed_at = now(),
    latency_post_to_apply_min = NULL, latency_detect_to_apply_min = NULL,
    post_to_apply_status = NULL, detect_to_apply_status = NULL;

  -- recompute derived values from the stored (possibly preserved) inputs
  UPDATE public.job_latency_metrics m SET
    latency_post_to_apply_min = CASE WHEN m.applied_at IS NOT NULL AND m.posted_at IS NOT NULL
                                      AND m.posted_at_precision = 'exact' AND m.posted_at <= m.applied_at
                                     THEN round((extract(epoch FROM (m.applied_at - m.posted_at)) / 60.0)::numeric, 1) END,
    post_to_apply_status = CASE WHEN m.applied_at IS NULL THEN 'unknown_no_applied_at'
                                WHEN m.posted_at IS NULL THEN 'unknown_no_posted_at'
                                WHEN m.posted_at_precision IS DISTINCT FROM 'exact' THEN 'unknown_precision_not_exact'
                                WHEN m.posted_at > m.applied_at THEN 'invalid_posted_after_applied'
                                ELSE 'computed' END,
    latency_detect_to_apply_min = CASE WHEN m.applied_at IS NOT NULL AND m.detected_at IS NOT NULL
                                        AND m.detected_at <= m.applied_at
                                       THEN round((extract(epoch FROM (m.applied_at - m.detected_at)) / 60.0)::numeric, 1) END,
    detect_to_apply_status = CASE WHEN m.applied_at IS NULL THEN 'unknown_no_applied_at'
                                  WHEN m.detected_at IS NULL THEN 'unknown_no_detected_at'
                                  WHEN m.detected_at > m.applied_at THEN 'invalid_detected_after_applied'
                                  ELSE 'computed' END
  WHERE m.job_fingerprint = p_fp;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.jobs_latency_metrics_on_submit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.status <> 'submitted' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'submitted'
     AND OLD.applied_at IS NOT DISTINCT FROM NEW.applied_at
     AND OLD.posted_at IS NOT DISTINCT FROM NEW.posted_at
     AND OLD.detected_at IS NOT DISTINCT FROM NEW.detected_at
     AND OLD.posted_at_precision IS NOT DISTINCT FROM NEW.posted_at_precision THEN
    RETURN NEW;
  END IF;
  PERFORM public.record_job_latency(
    NEW.fingerprint, NEW.company, NEW.title, NEW.ats, NEW.owner,
    NEW.posted_at, NEW.posted_at_precision,
    CASE WHEN NEW.posted_at_precision IS NULL THEN 'unknown' ELSE 'jobs.posted_at_precision' END,
    NEW.detected_at, NEW.applied_at,
    CASE WHEN TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'submitted' THEN now() ELSE NULL END,
    'trigger',
    coalesce(NEW.notes, '') ILIKE '%job76_test%' OR NEW.fingerprint LIKE 'job76test%');
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS jobs_50_latency_metrics ON public.jobs;
CREATE TRIGGER jobs_50_latency_metrics
AFTER INSERT OR UPDATE OF status, applied_at, posted_at, detected_at, posted_at_precision ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.jobs_latency_metrics_on_submit();

CREATE OR REPLACE VIEW public.v_job_latency_summary WITH (security_invoker = true) AS
SELECT
  CASE WHEN applied_at >= now() - interval '7 days' THEN 'last_7d' ELSE 'older' END AS window,
  coalesce(owner, 'unknown') AS owner,
  count(*) AS submitted_rows,
  count(*) FILTER (WHERE post_to_apply_status = 'computed') AS post_to_apply_n,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_post_to_apply_min)::numeric, 1) AS post_to_apply_median_min,
  round(percentile_cont(0.9) WITHIN GROUP (ORDER BY latency_post_to_apply_min)::numeric, 1) AS post_to_apply_p90_min,
  count(*) FILTER (WHERE detect_to_apply_status = 'computed') AS detect_to_apply_n,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_detect_to_apply_min)::numeric, 1) AS detect_to_apply_median_min,
  round(percentile_cont(0.9) WITHIN GROUP (ORDER BY latency_detect_to_apply_min)::numeric, 1) AS detect_to_apply_p90_min,
  count(*) FILTER (WHERE post_to_apply_status = 'unknown_no_posted_at') AS post_unknown_no_posted_at,
  count(*) FILTER (WHERE post_to_apply_status = 'unknown_precision_not_exact') AS post_unknown_precision_not_exact,
  count(*) FILTER (WHERE post_to_apply_status = 'unknown_no_applied_at') AS unknown_no_applied_at
FROM public.job_latency_metrics
WHERE NOT is_test
GROUP BY 1, 2;

CREATE OR REPLACE VIEW public.v_job_latency_overall WITH (security_invoker = true) AS
SELECT
  count(*) AS submitted_rows,
  count(*) FILTER (WHERE recorded_by = 'trigger') AS recorded_by_trigger,
  count(*) FILTER (WHERE recorded_by <> 'trigger') AS seeded_from_history,
  count(*) FILTER (WHERE post_to_apply_status = 'computed') AS post_to_apply_n,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_post_to_apply_min)::numeric, 1) AS post_to_apply_median_min,
  round(percentile_cont(0.9) WITHIN GROUP (ORDER BY latency_post_to_apply_min)::numeric, 1) AS post_to_apply_p90_min,
  round(min(latency_post_to_apply_min), 1) AS post_to_apply_min_min,
  round(max(latency_post_to_apply_min), 1) AS post_to_apply_max_min,
  count(*) FILTER (WHERE detect_to_apply_status = 'computed') AS detect_to_apply_n,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_detect_to_apply_min)::numeric, 1) AS detect_to_apply_median_min,
  round(percentile_cont(0.9) WITHIN GROUP (ORDER BY latency_detect_to_apply_min)::numeric, 1) AS detect_to_apply_p90_min,
  count(*) FILTER (WHERE post_to_apply_status = 'unknown_no_posted_at') AS post_unknown_no_posted_at,
  count(*) FILTER (WHERE post_to_apply_status = 'unknown_precision_not_exact') AS post_unknown_precision_not_exact,
  count(*) FILTER (WHERE post_to_apply_status = 'unknown_no_applied_at') AS unknown_no_applied_at,
  count(*) FILTER (WHERE detect_to_apply_status <> 'computed') AS detect_unknown
FROM public.job_latency_metrics
WHERE NOT is_test;

REVOKE ALL ON public.v_job_latency_summary FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.v_job_latency_overall FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_job_latency_summary TO service_role;
GRANT SELECT ON public.v_job_latency_overall TO service_role;

-- function privileges: service_role only (same as existing claim functions)
REVOKE ALL ON FUNCTION public.enqueue_jobops_request(text, text, text, text, jsonb, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_jobops_requests(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_jobops_request(bigint, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attention_resume_enqueue(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attention_resume_queue_sync() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_job_latency(text, text, text, text, text, timestamptz, text, text, timestamptz, timestamptz, timestamptz, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.jobs_latency_metrics_on_submit() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_jobops_request(text, text, text, text, jsonb, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_jobops_requests(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_jobops_request(bigint, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
