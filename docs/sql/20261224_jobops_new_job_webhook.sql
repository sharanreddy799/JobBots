-- 2026-12-24 JobOps new-job webhook (JOB-78)
-- Wakes the JobOps routine "New job intake + lane routing (webhook)"
-- (routine id: new-job-intake-lane-routing-webhook) when a job row becomes
-- status='new' with no owner. Event-driven only; no poller.
-- Does NOT modify jobs_20_status_webhook or notify_attention_webhook.
-- The HMAC signing secret lives in Supabase Vault as
-- 'jobops_new_job_webhook_secret'. It is never stored in this file.
-- Idempotent.

CREATE TABLE IF NOT EXISTS public.job_intake_webhook_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type text NOT NULL,
  fingerprint text,
  company text,
  title text,
  ats text,
  status text,
  owner text,
  net_request_id bigint,
  http_status integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.job_intake_webhook_events
  ADD COLUMN IF NOT EXISTS delivery text,
  ADD COLUMN IF NOT EXISTS error_msg text,
  ADD COLUMN IF NOT EXISTS delivery_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS job_intake_webhook_events_fp_idx
  ON public.job_intake_webhook_events (fingerprint, created_at DESC);
CREATE INDEX IF NOT EXISTS job_intake_webhook_events_req_idx
  ON public.job_intake_webhook_events (net_request_id);

ALTER TABLE public.job_intake_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.job_intake_webhook_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.job_intake_webhook_events TO service_role;

CREATE OR REPLACE FUNCTION public.notify_jobops_new_job()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, vault, net
AS $fn$
DECLARE
  v_secret text;
  v_event text;
  v_payload jsonb;
  v_body text;
  v_ts text;
  v_sig text;
  v_req bigint;
  v_delivery text;
  v_err text;
BEGIN
  -- Historical imports and rows explicitly marked no_wake never wake JobOps.
  IF coalesce(NEW.notes, '') ILIKE 'backfill:%'
     OR coalesce(NEW.notes, '') ILIKE '%no_wake%' THEN
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM 'new' OR NEW.owner IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_event := 'job_inserted_new';
  ELSIF TG_OP = 'UPDATE'
        AND (OLD.status IS DISTINCT FROM 'new' OR OLD.owner IS NOT NULL) THEN
    v_event := 'job_returned_new';
  ELSE
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'jobops_new_job_webhook_secret'
  LIMIT 1;

  IF v_secret IS NULL OR length(v_secret) = 0 THEN
    RAISE WARNING 'notify_jobops_new_job: vault secret jobops_new_job_webhook_secret missing; webhook not sent for %', NEW.fingerprint;
    INSERT INTO public.job_intake_webhook_events
      (event_type, fingerprint, company, title, ats, status, owner, net_request_id, delivery)
    VALUES
      (v_event, NEW.fingerprint, NEW.company, NEW.title, NEW.ats, NEW.status, NEW.owner, NULL, 'skipped_missing_secret');
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'source', 'jobs',
    'event_type', v_event,
    'op', TG_OP,
    'fingerprint', NEW.fingerprint,
    'job_id', NEW.job_id,
    'company', NEW.company,
    'title', NEW.title,
    'ats', NEW.ats,
    'location', NEW.location,
    'apply_url', NEW.apply_url,
    'status', NEW.status,
    'owner', NEW.owner,
    'notes', left(NEW.notes, 500),
    'detected_at', NEW.detected_at,
    'posted_at', NEW.posted_at,
    'occurred_at', clock_timestamp()
  );

  -- pg_net sends convert_to(body::text, 'UTF8'), so sign exactly v_payload::text.
  v_body := v_payload::text;
  v_ts := floor(extract(epoch FROM clock_timestamp()))::bigint::text;
  v_sig := encode(
    extensions.hmac(
      convert_to(v_ts || '.' || v_body, 'UTF8'),
      convert_to(v_secret, 'UTF8'),
      'sha256'
    ),
    'hex'
  );

  BEGIN
    SELECT net.http_post(
      url := 'https://api2.cursor.sh/automations/webhook/1cf088f4-4c7f-59b3-86f3-5e895cd9b955',
      body := v_payload,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'X-JobOps-Signature', 't=' || v_ts || ',v1=' || v_sig
      ),
      timeout_milliseconds := 10000
    ) INTO v_req;
    v_delivery := 'queued';
  EXCEPTION WHEN OTHERS THEN
    v_req := NULL;
    v_delivery := 'error';
    v_err := left(SQLERRM, 300);
  END;

  INSERT INTO public.job_intake_webhook_events
    (event_type, fingerprint, company, title, ats, status, owner, net_request_id, delivery, error_msg)
  VALUES
    (v_event, NEW.fingerprint, NEW.company, NEW.title, NEW.ats, NEW.status, NEW.owner, v_req, v_delivery, v_err);

  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.notify_jobops_new_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_jobops_new_job() TO service_role;

DROP TRIGGER IF EXISTS jobs_25_new_job_webhook ON public.jobs;
CREATE TRIGGER jobs_25_new_job_webhook
AFTER INSERT OR UPDATE OF status, owner ON public.jobs
FOR EACH ROW
EXECUTE FUNCTION public.notify_jobops_new_job();

-- Reconcile pg_net responses into the observability table.
CREATE OR REPLACE FUNCTION public.reconcile_job_intake_webhook_delivery()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, net
AS $fn$
DECLARE
  n integer;
BEGIN
  UPDATE public.job_intake_webhook_events e
  SET http_status = r.status_code,
      delivery = CASE
        WHEN r.status_code BETWEEN 200 AND 299 THEN 'delivered'
        WHEN r.status_code IS NOT NULL THEN 'http_' || r.status_code::text
        WHEN r.timed_out THEN 'timed_out'
        WHEN r.error_msg IS NOT NULL THEN 'error'
        ELSE e.delivery
      END,
      error_msg = coalesce(e.error_msg, left(r.error_msg, 300)),
      delivery_checked_at = now()
  FROM net._http_response r
  WHERE e.net_request_id = r.id
    AND (e.http_status IS DISTINCT FROM r.status_code OR e.delivery_checked_at IS NULL);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$fn$;

REVOKE ALL ON FUNCTION public.reconcile_job_intake_webhook_delivery() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_job_intake_webhook_delivery() TO service_role;

CREATE OR REPLACE VIEW public.v_job_intake_webhook_delivery
WITH (security_invoker = true) AS
SELECT
  e.id,
  e.event_type,
  e.fingerprint,
  e.company,
  e.title,
  e.ats,
  e.status,
  e.owner,
  e.net_request_id,
  coalesce(e.http_status, r.status_code) AS http_status,
  CASE
    WHEN e.net_request_id IS NULL THEN coalesce(e.delivery, 'not_sent')
    WHEN r.id IS NULL THEN 'pending'
    WHEN r.status_code BETWEEN 200 AND 299 THEN 'delivered'
    WHEN r.status_code IS NOT NULL THEN 'http_' || r.status_code::text
    WHEN r.timed_out THEN 'timed_out'
    WHEN r.error_msg IS NOT NULL THEN 'error'
    ELSE 'pending'
  END AS delivery_outcome,
  left(r.error_msg, 300) AS response_error,
  e.created_at,
  r.created AS response_at
FROM public.job_intake_webhook_events e
LEFT JOIN net._http_response r ON r.id = e.net_request_id;

REVOKE ALL ON public.v_job_intake_webhook_delivery FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_job_intake_webhook_delivery TO service_role;
