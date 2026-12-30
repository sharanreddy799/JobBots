-- JOB-75 event-driven observability + hold coverage (2026-12-23 CT)
-- 1) Notes-only holds: a lane that records a hold only in jobs.notes (status left new/claimed)
--    gets promoted to status='held', so the existing hold-capture trigger creates the attention item.
CREATE OR REPLACE FUNCTION public.jobs_promote_notes_hold()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  seg text;
BEGIN
  IF NEW.status NOT IN ('new', 'claimed') THEN
    RETURN NEW;
  END IF;
  IF coalesce(NEW.notes, '') ILIKE 'backfill:%' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.notes IS NOT DISTINCT FROM OLD.notes AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  -- explicit marker anywhere, or the newest note segment (after the last ' | ') starts with a hold word
  seg := btrim(regexp_replace(coalesce(NEW.notes, ''), '^.*\|', ''));
  IF coalesce(NEW.notes, '') ~* 'hold_sai'
     OR seg ~* '^(held|hold|on hold|hold_sai|pending_submit_review|needs_sai)([^a-z]|$)' THEN
    NEW.status := 'held';
    NEW.notes := coalesce(NEW.notes, '') || ' | Auto-promoted to held by jobs_05_promote_notes_hold (hold recorded in notes only).';
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS jobs_05_promote_notes_hold ON public.jobs;
CREATE TRIGGER jobs_05_promote_notes_hold
BEFORE INSERT OR UPDATE OF notes, status ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.jobs_promote_notes_hold();

-- Existing hold triggers listened to UPDATE OF status only. A BEFORE trigger that changes
-- NEW.status does not count as "status mentioned in UPDATE", so widen them to all updates.
-- Both functions already act only on real status transitions, so extra fires are no-ops.
DROP TRIGGER IF EXISTS jobs_10_sync_attention_on_hold ON public.jobs;
CREATE TRIGGER jobs_10_sync_attention_on_hold
AFTER INSERT OR UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.sync_job_hold_to_attention();

DROP TRIGGER IF EXISTS jobs_20_status_webhook ON public.jobs;
CREATE TRIGGER jobs_20_status_webhook
AFTER INSERT OR UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.notify_attention_webhook();

-- 2) Lifecycle table: wake -> claimed -> finished, stamped by triggers.
CREATE TABLE IF NOT EXISTS public.attention_resume_lifecycle (
  attention_id text PRIMARY KEY,
  job_fingerprint text,
  lane text,
  first_wake_at timestamptz,
  first_wake_event_id bigint,
  cleared_wake_at timestamptz,
  cleared_wake_event_id bigint,
  last_wake_at timestamptz,
  last_wake_event text,
  wake_count integer NOT NULL DEFAULT 0,
  ready_at timestamptz,
  claimed_at timestamptz,
  claimed_by text,
  claim_count integer NOT NULL DEFAULT 0,
  released_at timestamptz,
  finished_at timestamptz,
  finish_status text,
  finish_fingerprint text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.attention_resume_lifecycle ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attention_resume_lifecycle FROM anon, authenticated;
GRANT SELECT ON public.attention_resume_lifecycle TO service_role;

-- wake stamps from webhook event log
CREATE OR REPLACE FUNCTION public.attention_lifecycle_on_webhook()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_ids text[];
BEGIN
  IF NEW.source_table = 'attention_items' THEN
    v_ids := ARRAY[NEW.row_id];
  ELSIF NEW.source_table = 'jobs' THEN
    SELECT array_agg(a.id) INTO v_ids
    FROM public.attention_items a
    JOIN public.jobs j ON j.fingerprint = NEW.row_id
    WHERE public.attention_job_matches(a.job_ids, a.job_fingerprints, j.fingerprint, j.job_id, j.apply_url);
  END IF;
  IF v_ids IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.attention_resume_lifecycle AS l
    (attention_id, first_wake_at, first_wake_event_id, cleared_wake_at, cleared_wake_event_id,
     last_wake_at, last_wake_event, wake_count, updated_at)
  SELECT x, NEW.created_at, NEW.id,
         CASE WHEN NEW.event = 'attention_cleared' THEN NEW.created_at END,
         CASE WHEN NEW.event = 'attention_cleared' THEN NEW.id END,
         NEW.created_at, NEW.event, 1, now()
  FROM unnest(v_ids) AS x
  WHERE EXISTS (SELECT 1 FROM public.attention_items a WHERE a.id = x)
  ON CONFLICT (attention_id) DO UPDATE
  SET first_wake_at = coalesce(l.first_wake_at, EXCLUDED.first_wake_at),
      first_wake_event_id = coalesce(l.first_wake_event_id, EXCLUDED.first_wake_event_id),
      cleared_wake_at = CASE WHEN NEW.event = 'attention_cleared' AND (l.finished_at IS NULL OR l.cleared_wake_at IS NULL)
                             THEN coalesce(EXCLUDED.cleared_wake_at, l.cleared_wake_at) ELSE l.cleared_wake_at END,
      cleared_wake_event_id = CASE WHEN NEW.event = 'attention_cleared' AND (l.finished_at IS NULL OR l.cleared_wake_event_id IS NULL)
                             THEN coalesce(EXCLUDED.cleared_wake_event_id, l.cleared_wake_event_id) ELSE l.cleared_wake_event_id END,
      last_wake_at = EXCLUDED.last_wake_at,
      last_wake_event = EXCLUDED.last_wake_event,
      wake_count = l.wake_count + 1,
      updated_at = now();
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS attention_webhook_events_lifecycle ON public.attention_webhook_events;
CREATE TRIGGER attention_webhook_events_lifecycle
AFTER INSERT ON public.attention_webhook_events
FOR EACH ROW EXECUTE FUNCTION public.attention_lifecycle_on_webhook();

-- ready / claimed / released / completed stamps from attention_items
CREATE OR REPLACE FUNCTION public.attention_lifecycle_on_item()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.id = 'amazon-identity-verification' OR NEW.resume_state = 'parked' THEN
    RETURN NEW;
  END IF;

  IF NEW.resume_state = 'ready_to_resume' AND (TG_OP = 'INSERT' OR OLD.resume_state IS DISTINCT FROM 'ready_to_resume') THEN
    INSERT INTO public.attention_resume_lifecycle (attention_id, ready_at) VALUES (NEW.id, now())
    ON CONFLICT (attention_id) DO UPDATE SET ready_at = now(), updated_at = now();
  END IF;

  IF NEW.resume_state = 'claimed' AND (TG_OP = 'INSERT' OR OLD.resume_state IS DISTINCT FROM 'claimed'
                                        OR OLD.claimed_at IS DISTINCT FROM NEW.claimed_at) THEN
    INSERT INTO public.attention_resume_lifecycle (attention_id, claimed_at, claimed_by, lane, claim_count)
    VALUES (NEW.id, coalesce(NEW.claimed_at, now()), NEW.claimed_by, NEW.claimed_by, 1)
    ON CONFLICT (attention_id) DO UPDATE
    SET claimed_at = coalesce(NEW.claimed_at, now()),
        claimed_by = NEW.claimed_by,
        lane = coalesce(NEW.claimed_by, public.attention_resume_lifecycle.lane),
        claim_count = public.attention_resume_lifecycle.claim_count + 1,
        finished_at = NULL, finish_status = NULL, finish_fingerprint = NULL,
        updated_at = now();
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.resume_state = 'claimed' AND NEW.resume_state = 'ready_to_resume' THEN
    UPDATE public.attention_resume_lifecycle SET released_at = now(), updated_at = now() WHERE attention_id = NEW.id;
  END IF;

  IF NEW.resume_state = 'completed' AND (TG_OP = 'INSERT' OR OLD.resume_state IS DISTINCT FROM 'completed') THEN
    INSERT INTO public.attention_resume_lifecycle (attention_id, finished_at, finish_status)
    VALUES (NEW.id, now(), 'completed')
    ON CONFLICT (attention_id) DO UPDATE
    SET finished_at = coalesce(public.attention_resume_lifecycle.finished_at, now()),
        finish_status = coalesce(public.attention_resume_lifecycle.finish_status, 'completed'),
        updated_at = now();
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS attention_items_30_lifecycle ON public.attention_items;
CREATE TRIGGER attention_items_30_lifecycle
AFTER INSERT OR UPDATE ON public.attention_items
FOR EACH ROW EXECUTE FUNCTION public.attention_lifecycle_on_item();

-- finished stamps from jobs reaching submitted / skipped / failed after a claim
CREATE OR REPLACE FUNCTION public.attention_lifecycle_on_job()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.status IN ('submitted', 'skipped', 'failed') AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE public.attention_resume_lifecycle l
    SET finished_at = now(),
        finish_status = NEW.status,
        finish_fingerprint = NEW.fingerprint,
        lane = coalesce(l.lane, NEW.owner),
        updated_at = now()
    FROM public.attention_items a
    WHERE a.id = l.attention_id
      AND a.id <> 'amazon-identity-verification'
      AND l.claimed_at IS NOT NULL
      AND public.attention_job_matches(a.job_ids, a.job_fingerprints, NEW.fingerprint, NEW.job_id, NEW.apply_url);
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS jobs_30_lifecycle_finish ON public.jobs;
CREATE TRIGGER jobs_30_lifecycle_finish
AFTER UPDATE ON public.jobs
FOR EACH ROW EXECUTE FUNCTION public.attention_lifecycle_on_job();

-- 3) Delivery outcome per webhook event (joins pg_net response; no poller needed)
CREATE OR REPLACE VIEW public.v_attention_webhook_delivery
WITH (security_barrier = true) AS
SELECT e.id AS event_id,
       e.created_at AS sent_at,
       e.source_table, e.event, e.row_id, e.old_status, e.new_status,
       e.request_id, e.delivery AS enqueue_state,
       r.status_code AS http_status,
       r.timed_out,
       r.created AS response_at,
       left(r.error_msg, 200) AS http_error,
       CASE
         WHEN e.delivery = 'skipped_missing_secret' THEN 'skipped_missing_secret'
         WHEN e.delivery = 'error' THEN 'enqueue_error'
         WHEN e.request_id IS NULL THEN 'no_request'
         WHEN r.id IS NULL AND e.created_at > now() - interval '2 minutes' THEN 'pending'
         WHEN r.id IS NULL THEN 'response_expired_or_missing'
         WHEN r.timed_out THEN 'timed_out'
         WHEN r.status_code BETWEEN 200 AND 299 THEN 'delivered'
         WHEN r.status_code IS NOT NULL THEN 'http_' || r.status_code
         ELSE 'failed'
       END AS delivery_outcome
FROM public.attention_webhook_events e
LEFT JOIN net._http_response r ON r.id = e.request_id;

-- 4) End-to-end lifecycle per attention item
CREATE OR REPLACE VIEW public.v_attention_lifecycle
WITH (security_barrier = true) AS
SELECT a.id AS attention_id,
       a.kind, a.company, a.status, a.needs_sai, a.resume_state, a.claimed_by,
       l.lane,
       lj.fingerprints AS linked_job_fingerprints,
       lj.statuses AS linked_job_statuses,
       l.first_wake_at,
       l.cleared_wake_at,
       l.last_wake_at,
       l.last_wake_event,
       l.wake_count,
       dw.delivery_outcome AS last_wake_delivery,
       dw.http_status AS last_wake_http_status,
       coalesce(l.ready_at, CASE WHEN a.resume_state IN ('ready_to_resume','claimed') THEN a.answered_at END) AS ready_at,
       coalesce(l.claimed_at, a.claimed_at) AS claimed_at,
       l.claim_count,
       l.released_at,
       l.finished_at,
       l.finish_status,
       l.finish_fingerprint,
       round(extract(epoch FROM (coalesce(l.claimed_at, a.claimed_at) - l.cleared_wake_at)) / 60.0, 1) AS wake_to_claim_min,
       round(extract(epoch FROM (l.finished_at - coalesce(l.claimed_at, a.claimed_at))) / 60.0, 1) AS claim_to_finish_min,
       round(extract(epoch FROM (l.finished_at - l.cleared_wake_at)) / 60.0, 1) AS wake_to_finish_min,
       CASE
         WHEN a.resume_state = 'parked' THEN 'parked'
         WHEN a.resume_state = 'dismissed' THEN 'dismissed'
         WHEN l.finished_at IS NOT NULL THEN 'finished_' || coalesce(l.finish_status, 'completed')
         WHEN a.resume_state = 'completed' THEN 'finished_completed'
         WHEN a.resume_state = 'claimed' AND a.claimed_at < now() - interval '30 minutes' THEN 'claim_stale'
         WHEN a.resume_state = 'claimed' THEN 'claimed_in_progress'
         WHEN a.resume_state = 'ready_to_resume' THEN 'ready_unclaimed'
         WHEN a.resume_state = 'blocked_no_answer' THEN 'blocked_no_answer'
         ELSE 'waiting_on_sai'
       END AS lifecycle_stage
FROM public.attention_items a
LEFT JOIN public.attention_resume_lifecycle l ON l.attention_id = a.id
LEFT JOIN LATERAL (
  SELECT d.delivery_outcome, d.http_status
  FROM public.v_attention_webhook_delivery d
  WHERE d.source_table = 'attention_items' AND d.row_id = a.id
  ORDER BY d.event_id DESC LIMIT 1
) dw ON true
LEFT JOIN LATERAL (
  SELECT array_agg(j.fingerprint ORDER BY j.fingerprint) AS fingerprints,
         array_agg(j.status ORDER BY j.fingerprint) AS statuses
  FROM public.jobs j
  WHERE public.attention_job_matches(a.job_ids, a.job_fingerprints, j.fingerprint, j.job_id, j.apply_url)
) lj ON true;

REVOKE ALL ON public.v_attention_webhook_delivery, public.v_attention_lifecycle FROM anon, authenticated;
GRANT SELECT ON public.v_attention_webhook_delivery, public.v_attention_lifecycle TO service_role;
REVOKE ALL ON FUNCTION public.jobs_promote_notes_hold(), public.attention_lifecycle_on_webhook(),
  public.attention_lifecycle_on_item(), public.attention_lifecycle_on_job() FROM public, anon, authenticated;
