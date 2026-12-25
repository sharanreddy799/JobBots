-- 2026-12-25: Stable lead_uuid tracing + TsentaBot/ApplyEngine priority queues + lane-wake trigger
-- Idempotent migration for project kbfncgvdhlehlqdjirif.
-- Keeps BOTH new-job triggers enabled:
--   - jobs_25_new_job_webhook (JobOps routing)
--   - jobs_25_new_lead_webhook (SystemObserver observability)

-- ============================================================================
-- 1. Stable lead_uuid on public.jobs, job_intake_webhook_events, job_latency_metrics
-- ============================================================================

ALTER TABLE public.jobs
  ADD COLUMN IF NOT EXISTS lead_uuid uuid NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS jobs_lead_uuid_uidx
  ON public.jobs (lead_uuid);

ALTER TABLE public.job_intake_webhook_events
  ADD COLUMN IF NOT EXISTS lead_uuid uuid;

CREATE INDEX IF NOT EXISTS job_intake_webhook_events_lead_uuid_idx
  ON public.job_intake_webhook_events (lead_uuid);

ALTER TABLE public.job_latency_metrics
  ADD COLUMN IF NOT EXISTS lead_uuid uuid;

CREATE INDEX IF NOT EXISTS job_latency_metrics_lead_uuid_idx
  ON public.job_latency_metrics (lead_uuid);

-- Read-only join backfill onto metrics & intake events (does not touch public.jobs)
UPDATE public.job_latency_metrics m
SET lead_uuid = j.lead_uuid
FROM public.jobs j
WHERE m.job_fingerprint = j.fingerprint
  AND m.lead_uuid IS NULL;

UPDATE public.job_intake_webhook_events e
SET lead_uuid = j.lead_uuid
FROM public.jobs j
WHERE e.fingerprint = j.fingerprint
  AND e.lead_uuid IS NULL;

-- ============================================================================
-- 2. Update latency functions to propagate lead_uuid
--    (notify_jobops_new_job and notify_new_job_webhook already propagate lead_uuid)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.record_job_latency(
  p_fp text,
  p_company text,
  p_title text,
  p_ats text,
  p_owner text,
  p_posted timestamp with time zone,
  p_precision text,
  p_precision_source text,
  p_detected timestamp with time zone,
  p_applied timestamp with time zone,
  p_submitted_seen timestamp with time zone,
  p_recorded_by text,
  p_is_test boolean
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_prec text := lower(nullif(trim(coalesce(p_precision, '')), ''));
  v_post numeric; v_det numeric; v_ps text; v_ds text;
  v_lead_uuid uuid;
BEGIN
  SELECT j.lead_uuid INTO v_lead_uuid
  FROM public.jobs j
  WHERE j.fingerprint = p_fp;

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
    job_fingerprint, lead_uuid, company, title, ats, owner, posted_at, posted_at_precision, precision_source,
    detected_at, applied_at, submitted_seen_at, latency_post_to_apply_min, latency_detect_to_apply_min,
    post_to_apply_status, detect_to_apply_status, recorded_by, is_test, computed_at)
  VALUES (p_fp, v_lead_uuid, p_company, p_title, p_ats, p_owner, p_posted, v_prec, p_precision_source,
    p_detected, p_applied, p_submitted_seen, v_post, v_det, v_ps, v_ds, p_recorded_by, coalesce(p_is_test, false), now())
  ON CONFLICT (job_fingerprint) DO UPDATE SET
    lead_uuid = coalesce(EXCLUDED.lead_uuid, m.lead_uuid),
    company = EXCLUDED.company, title = EXCLUDED.title, ats = EXCLUDED.ats, owner = EXCLUDED.owner,
    posted_at = EXCLUDED.posted_at,
    posted_at_precision = coalesce(EXCLUDED.posted_at_precision, m.posted_at_precision),
    precision_source = CASE WHEN EXCLUDED.posted_at_precision IS NULL AND m.posted_at_precision IS NOT NULL
                            THEN m.precision_source ELSE EXCLUDED.precision_source END,
    detected_at = EXCLUDED.detected_at,
    applied_at = coalesce(m.applied_at, EXCLUDED.applied_at),
    submitted_seen_at = coalesce(m.submitted_seen_at, EXCLUDED.submitted_seen_at),
    recorded_by = CASE WHEN m.recorded_by = 'trigger' THEN 'trigger' ELSE EXCLUDED.recorded_by END,
    is_test = EXCLUDED.is_test,
    computed_at = now(),
    latency_post_to_apply_min = NULL, latency_detect_to_apply_min = NULL,
    post_to_apply_status = NULL, detect_to_apply_status = NULL;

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
$function$;

CREATE OR REPLACE FUNCTION public.jobs_latency_metrics_on_submit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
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
    coalesce(NEW.notes, '') ILIKE '%job76_test%' OR NEW.fingerprint LIKE 'job76test%' OR coalesce(NEW.notes, '') ILIKE '%job79_test%');
  UPDATE public.job_latency_metrics
  SET lead_uuid = NEW.lead_uuid
  WHERE job_fingerprint = NEW.fingerprint
    AND lead_uuid IS DISTINCT FROM NEW.lead_uuid;
  RETURN NEW;
END;
$function$;

-- ============================================================================
-- 3. Priority queue table for TsentaBot and ApplyEngine + lane webhook endpoints
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.lane_priority_queue (
  id bigserial PRIMARY KEY,
  lane text NOT NULL CHECK (lane IN ('tsenta', 'applyengine')),
  lead_uuid uuid NOT NULL,
  fingerprint text NOT NULL REFERENCES public.jobs(fingerprint) ON DELETE CASCADE,
  priority integer NOT NULL DEFAULT 100,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'claimed', 'done', 'failed', 'skipped', 'canceled')),
  enqueued_by text NOT NULL DEFAULT 'jobops',
  reason text,
  claimed_by text,
  claimed_at timestamptz,
  finished_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  webhook_request_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.lane_priority_queue
  ADD COLUMN IF NOT EXISTS webhook_request_id bigint;

CREATE UNIQUE INDEX IF NOT EXISTS lane_priority_queue_active_uidx
  ON public.lane_priority_queue (lane, fingerprint)
  WHERE status IN ('queued', 'claimed');

CREATE INDEX IF NOT EXISTS lane_priority_queue_order_idx
  ON public.lane_priority_queue (lane, status, priority DESC, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS lane_priority_queue_lead_uuid_idx
  ON public.lane_priority_queue (lead_uuid);

CREATE INDEX IF NOT EXISTS lane_priority_queue_fingerprint_idx
  ON public.lane_priority_queue (fingerprint);

ALTER TABLE public.lane_priority_queue ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lane_priority_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.lane_priority_queue TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.lane_priority_queue_id_seq TO service_role;

CREATE TABLE IF NOT EXISTS public.lane_webhook_endpoints (
  lane text PRIMARY KEY CHECK (lane IN ('tsenta', 'applyengine')),
  webhook_url text,
  vault_secret_name text,
  signature_header text NOT NULL DEFAULT 'X-Lane-Signature',
  auth_mode text NOT NULL DEFAULT 'hmac' CHECK (auth_mode IN ('hmac', 'bearer')),
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.lane_webhook_endpoints ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.lane_webhook_endpoints FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.lane_webhook_endpoints TO service_role;

INSERT INTO public.lane_webhook_endpoints (lane, webhook_url, vault_secret_name, signature_header, auth_mode, enabled)
VALUES
  ('tsenta', NULL, 'tsenta_queue_webhook_secret', 'X-Lane-Signature', 'hmac', false),
  ('applyengine', NULL, 'applyengine_queue_webhook_secret', 'X-Lane-Signature', 'hmac', false)
ON CONFLICT (lane) DO NOTHING;

-- ============================================================================
-- 4. Lane-wake trigger on public.lane_priority_queue
-- ============================================================================

CREATE OR REPLACE FUNCTION public.notify_lane_queue_webhook()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'vault', 'net'
AS $function$
DECLARE
  v_ep public.lane_webhook_endpoints%ROWTYPE;
  v_secret text;
  v_payload jsonb;
  v_headers jsonb;
  v_ts text;
  v_sig text;
  v_req bigint;
BEGIN
  IF coalesce(NEW.reason, '') ILIKE '%no_wake%' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_ep
  FROM public.lane_webhook_endpoints
  WHERE lane = NEW.lane
    AND enabled = true
    AND webhook_url IS NOT NULL
    AND length(trim(webhook_url)) > 0;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_ep.vault_secret_name IS NULL OR length(trim(v_ep.vault_secret_name)) = 0 THEN
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = v_ep.vault_secret_name
  LIMIT 1;

  IF v_secret IS NULL OR length(v_secret) = 0 THEN
    RAISE WARNING 'notify_lane_queue_webhook: vault secret % missing for lane %; skipping webhook for queue_id=%',
      v_ep.vault_secret_name, NEW.lane, NEW.id;
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'event_type', 'lane_job_queued',
    'queue_id', NEW.id,
    'lane', NEW.lane,
    'lead_uuid', NEW.lead_uuid,
    'fingerprint', NEW.fingerprint,
    'priority', NEW.priority,
    'reason', NEW.reason,
    'created_at', NEW.created_at
  );

  IF v_ep.auth_mode = 'bearer' THEN
    v_headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    );
  ELSE
    v_ts := floor(extract(epoch FROM clock_timestamp()))::bigint::text;
    v_sig := encode(
      extensions.hmac(
        convert_to(v_ts || '.' || v_payload::text, 'UTF8'),
        convert_to(v_secret, 'UTF8'),
        'sha256'
      ),
      'hex'
    );
    v_headers := jsonb_build_object(
      'Content-Type', 'application/json',
      coalesce(nullif(trim(v_ep.signature_header), ''), 'X-Lane-Signature'), 't=' || v_ts || ',v1=' || v_sig
    );
  END IF;

  BEGIN
    SELECT net.http_post(
      url := v_ep.webhook_url,
      body := v_payload,
      headers := v_headers,
      timeout_milliseconds := 10000
    ) INTO v_req;

    IF v_req IS NOT NULL THEN
      UPDATE public.lane_priority_queue
      SET webhook_request_id = v_req,
          updated_at = now()
      WHERE id = NEW.id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'notify_lane_queue_webhook: http_post failed for lane=% queue_id=%: %', NEW.lane, NEW.id, left(SQLERRM, 200);
  END;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS lane_priority_queue_10_wake_lane ON public.lane_priority_queue;
CREATE TRIGGER lane_priority_queue_10_wake_lane
  AFTER INSERT ON public.lane_priority_queue
  FOR EACH ROW
  WHEN (NEW.status = 'queued')
  EXECUTE FUNCTION public.notify_lane_queue_webhook();

-- ============================================================================
-- 5. Convenience views & end-to-end lead trace view
-- ============================================================================

CREATE OR REPLACE VIEW public.v_tsenta_priority_queue
WITH (security_invoker = true) AS
SELECT
  q.id,
  q.lane,
  q.lead_uuid,
  q.fingerprint,
  q.priority,
  q.status,
  q.enqueued_by,
  q.reason,
  q.claimed_by,
  q.claimed_at,
  q.attempts,
  q.webhook_request_id,
  q.payload,
  q.created_at,
  q.updated_at,
  j.company,
  j.title,
  j.ats,
  j.apply_url,
  j.location,
  j.status AS job_status,
  j.owner AS job_owner,
  j.detected_at,
  j.posted_at,
  j.notes
FROM public.lane_priority_queue q
JOIN public.jobs j ON j.fingerprint = q.fingerprint
WHERE q.lane = 'tsenta'
  AND q.status = 'queued'
ORDER BY q.priority DESC, q.created_at ASC, q.id ASC;

CREATE OR REPLACE VIEW public.v_applyengine_priority_queue
WITH (security_invoker = true) AS
SELECT
  q.id,
  q.lane,
  q.lead_uuid,
  q.fingerprint,
  q.priority,
  q.status,
  q.enqueued_by,
  q.reason,
  q.claimed_by,
  q.claimed_at,
  q.attempts,
  q.webhook_request_id,
  q.payload,
  q.created_at,
  q.updated_at,
  j.company,
  j.title,
  j.ats,
  j.apply_url,
  j.location,
  j.status AS job_status,
  j.owner AS job_owner,
  j.detected_at,
  j.posted_at,
  j.notes
FROM public.lane_priority_queue q
JOIN public.jobs j ON j.fingerprint = q.fingerprint
WHERE q.lane = 'applyengine'
  AND q.status = 'queued'
ORDER BY q.priority DESC, q.created_at ASC, q.id ASC;

DROP VIEW IF EXISTS public.v_lead_trace;
CREATE VIEW public.v_lead_trace
WITH (security_invoker = true) AS
SELECT
  j.lead_uuid,
  j.fingerprint,
  j.company,
  j.title,
  j.ats,
  j.apply_url,
  j.status,
  j.status AS job_status,
  j.owner,
  lq.lane,
  lq.id AS queue_id,
  lq.status AS queue_status,
  lq.priority,
  lq.attempts AS queue_attempts,
  lq.webhook_request_id AS lane_webhook_request_id,
  rq.status AS request_queue_status,
  rq.priority AS queue_priority,
  rq.kind AS queue_kind,
  ji.event_type AS webhook_event_type,
  ji.delivery AS webhook_delivery,
  ji.http_status AS webhook_http_status,
  ji.created_at AS webhook_intake_at,
  COALESCE(ji.delivery, CASE WHEN ji.http_status IS NOT NULL THEN ji.http_status::text END) AS webhook_intake_status,
  ji.http_status AS webhook_intake_http_status,
  ob.created_at AS observer_webhook_at,
  ob.delivery AS observer_webhook_status,
  COALESCE(att.open_attention_count, 0) AS open_attention_count,
  j.posted_at,
  j.posted_at_precision,
  j.detected_at,
  ji.created_at AS webhook_sent_at,
  lq.created_at AS queued_at,
  lq.claimed_at AS queue_claimed_at,
  lq.finished_at AS queue_finished_at,
  COALESCE(j.applied_at, lm.applied_at) AS applied_at,
  CASE
    WHEN ji.created_at IS NOT NULL AND j.detected_at IS NOT NULL
    THEN round(extract(epoch FROM (ji.created_at - j.detected_at))::numeric, 2)
  END AS detect_to_webhook_sec,
  CASE
    WHEN lq.created_at IS NOT NULL AND ji.created_at IS NOT NULL
    THEN round(extract(epoch FROM (lq.created_at - ji.created_at))::numeric, 2)
  END AS webhook_to_queue_sec,
  CASE
    WHEN lq.claimed_at IS NOT NULL AND lq.created_at IS NOT NULL
    THEN round(extract(epoch FROM (lq.claimed_at - lq.created_at))::numeric, 2)
  END AS queue_wait_sec,
  CASE
    WHEN COALESCE(j.applied_at, lm.applied_at) IS NOT NULL AND lq.claimed_at IS NOT NULL
    THEN round(extract(epoch FROM (COALESCE(j.applied_at, lm.applied_at) - lq.claimed_at))::numeric, 2)
  END AS claim_to_apply_sec,
  COALESCE(
    lm.latency_detect_to_apply_min,
    CASE
      WHEN COALESCE(j.applied_at, lm.applied_at) IS NOT NULL
           AND j.detected_at IS NOT NULL
           AND j.detected_at <= COALESCE(j.applied_at, lm.applied_at)
      THEN round((extract(epoch FROM (COALESCE(j.applied_at, lm.applied_at) - j.detected_at)) / 60.0)::numeric, 1)
    END
  ) AS detect_to_apply_min,
  CASE
    WHEN j.posted_at_precision = 'exact'
         AND j.posted_at IS NOT NULL
         AND COALESCE(j.applied_at, lm.applied_at) IS NOT NULL
         AND j.posted_at <= COALESCE(j.applied_at, lm.applied_at)
    THEN round((extract(epoch FROM (COALESCE(j.applied_at, lm.applied_at) - j.posted_at)) / 60.0)::numeric, 1)
  END AS post_to_apply_min,
  lm.latency_detect_to_apply_min,
  lm.latency_post_to_apply_min,
  j.notes
FROM public.jobs j
LEFT JOIN LATERAL (
  SELECT e.event_type, e.delivery, e.http_status, e.created_at
  FROM public.job_intake_webhook_events e
  WHERE e.lead_uuid = j.lead_uuid OR e.fingerprint = j.fingerprint
  ORDER BY e.created_at DESC, e.id DESC
  LIMIT 1
) ji ON true
LEFT JOIN LATERAL (
  SELECT e.created_at, e.delivery
  FROM public.attention_webhook_events e
  WHERE e.event = 'job_new'
    AND (e.lead_uuid = j.lead_uuid OR e.row_id = j.fingerprint)
  ORDER BY e.created_at DESC, e.id DESC
  LIMIT 1
) ob ON true
LEFT JOIN LATERAL (
  SELECT q.id, q.lane, q.status, q.priority, q.attempts, q.webhook_request_id, q.created_at, q.claimed_at, q.finished_at
  FROM public.lane_priority_queue q
  WHERE q.fingerprint = j.fingerprint
  ORDER BY q.created_at DESC, q.id DESC
  LIMIT 1
) lq ON true
LEFT JOIN LATERAL (
  SELECT q.status, q.priority, q.kind
  FROM public.jobops_request_queue q
  WHERE q.lead_uuid = j.lead_uuid
     OR (q.payload ->> 'job_fingerprint') = j.fingerprint
     OR (q.payload ->> 'fingerprint') = j.fingerprint
     OR q.dedupe_key = ('new_job_route:' || j.fingerprint)
  ORDER BY q.id DESC
  LIMIT 1
) rq ON true
LEFT JOIN LATERAL (
  SELECT count(*)::integer AS open_attention_count
  FROM public.attention_items a
  WHERE a.status IN ('open', 'held')
    AND (
      a.lead_uuid = j.lead_uuid
      OR j.fingerprint = ANY(COALESCE(a.job_fingerprints, '{}'::text[]))
      OR j.fingerprint = ANY(COALESCE(a.job_ids, '{}'::text[]))
    )
) att ON true
LEFT JOIN public.job_latency_metrics lm
  ON lm.job_fingerprint = j.fingerprint;

REVOKE ALL ON TABLE public.v_tsenta_priority_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_tsenta_priority_queue TO service_role;

REVOKE ALL ON TABLE public.v_applyengine_priority_queue FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_applyengine_priority_queue TO service_role;

REVOKE ALL ON TABLE public.v_lead_trace FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_lead_trace TO service_role;

-- ============================================================================
-- 6. Atomic SQL RPC functions for lane priority queues
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enqueue_lane_job(
  p_lane text,
  p_fingerprint text,
  p_priority integer DEFAULT 100,
  p_reason text DEFAULT NULL,
  p_enqueued_by text DEFAULT 'jobops',
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS public.lane_priority_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_lane text := lower(trim(coalesce(p_lane, '')));
  v_lead_uuid uuid;
  v_row public.lane_priority_queue;
BEGIN
  IF v_lane IN ('tsenta', 'tsentabot') THEN
    v_lane := 'tsenta';
  ELSIF v_lane IN ('applyengine', 'ae') THEN
    v_lane := 'applyengine';
  ELSE
    RAISE EXCEPTION 'Invalid lane: % (expected tsenta or applyengine)', p_lane;
  END IF;

  SELECT j.lead_uuid INTO v_lead_uuid
  FROM public.jobs j
  WHERE j.fingerprint = p_fingerprint;

  IF v_lead_uuid IS NULL THEN
    RAISE EXCEPTION 'Job fingerprint not found in public.jobs: %', p_fingerprint;
  END IF;

  INSERT INTO public.lane_priority_queue AS q (
    lane, lead_uuid, fingerprint, priority, status, enqueued_by, reason, payload
  )
  VALUES (
    v_lane, v_lead_uuid, p_fingerprint, coalesce(p_priority, 100), 'queued',
    coalesce(nullif(trim(p_enqueued_by), ''), 'jobops'),
    p_reason, coalesce(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (lane, fingerprint) WHERE status IN ('queued', 'claimed')
  DO UPDATE SET
    priority = GREATEST(q.priority, EXCLUDED.priority),
    reason = COALESCE(EXCLUDED.reason, q.reason),
    payload = q.payload || EXCLUDED.payload,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_next_lane_job(
  p_lane text,
  p_worker text,
  p_stale_minutes integer DEFAULT 45
)
RETURNS TABLE (
  queue_id bigint,
  lane text,
  lead_uuid uuid,
  fingerprint text,
  priority integer,
  queue_status text,
  enqueued_by text,
  reason text,
  claimed_by text,
  claimed_at timestamptz,
  attempts integer,
  payload jsonb,
  created_at timestamptz,
  company text,
  title text,
  ats text,
  apply_url text,
  location text,
  notes text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_lane text := lower(trim(coalesce(p_lane, '')));
  v_claimed public.lane_priority_queue;
BEGIN
  IF v_lane IN ('tsenta', 'tsentabot') THEN
    v_lane := 'tsenta';
  ELSIF v_lane IN ('applyengine', 'ae') THEN
    v_lane := 'applyengine';
  ELSE
    RAISE EXCEPTION 'Invalid lane: % (expected tsenta or applyengine)', p_lane;
  END IF;

  UPDATE public.lane_priority_queue q
  SET status = 'queued',
      claimed_by = NULL,
      claimed_at = NULL,
      updated_at = now()
  WHERE q.lane = v_lane
    AND q.status = 'claimed'
    AND q.claimed_at IS NOT NULL
    AND q.claimed_at < now() - make_interval(mins => greatest(coalesce(p_stale_minutes, 45), 1));

  WITH next_item AS (
    SELECT q.id
    FROM public.lane_priority_queue q
    WHERE q.lane = v_lane
      AND q.status = 'queued'
    ORDER BY q.priority DESC, q.created_at ASC, q.id ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.lane_priority_queue q
  SET status = 'claimed',
      claimed_by = coalesce(nullif(trim(p_worker), ''), v_lane),
      claimed_at = now(),
      attempts = q.attempts + 1,
      updated_at = now()
  FROM next_item n
  WHERE q.id = n.id
  RETURNING q.* INTO v_claimed;

  IF v_claimed.id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.jobs j
  SET owner = v_lane,
      status = 'claimed',
      updated_at = now()
  WHERE j.fingerprint = v_claimed.fingerprint
    AND j.status = 'new'
    AND j.owner IS NULL;

  RETURN QUERY
  SELECT
    v_claimed.id AS queue_id,
    v_claimed.lane,
    v_claimed.lead_uuid,
    v_claimed.fingerprint,
    v_claimed.priority,
    v_claimed.status AS queue_status,
    v_claimed.enqueued_by,
    v_claimed.reason,
    v_claimed.claimed_by,
    v_claimed.claimed_at,
    v_claimed.attempts,
    v_claimed.payload,
    v_claimed.created_at,
    j.company,
    j.title,
    j.ats,
    j.apply_url,
    j.location,
    j.notes
  FROM public.jobs j
  WHERE j.fingerprint = v_claimed.fingerprint;
END;
$function$;

CREATE OR REPLACE FUNCTION public.finish_lane_job(
  p_queue_id bigint,
  p_status text,
  p_note text DEFAULT NULL,
  p_requeue boolean DEFAULT false
)
RETURNS public.lane_priority_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text := lower(trim(coalesce(p_status, '')));
  v_row public.lane_priority_queue;
BEGIN
  IF coalesce(p_requeue, false) THEN
    UPDATE public.lane_priority_queue q
    SET status = 'queued',
        claimed_by = NULL,
        claimed_at = NULL,
        finished_at = NULL,
        last_error = COALESCE(p_note, q.last_error),
        updated_at = now()
    WHERE q.id = p_queue_id
    RETURNING q.* INTO v_row;
  ELSE
    IF v_status NOT IN ('done', 'failed', 'skipped', 'canceled') THEN
      RAISE EXCEPTION 'Invalid finish status: % (expected done, failed, skipped, or canceled)', p_status;
    END IF;
    UPDATE public.lane_priority_queue q
    SET status = v_status,
        finished_at = now(),
        last_error = COALESCE(p_note, q.last_error),
        updated_at = now()
    WHERE q.id = p_queue_id
    RETURNING q.* INTO v_row;
  END IF;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'lane_priority_queue id not found: %', p_queue_id;
  END IF;

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.enqueue_lane_job(text, text, integer, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_lane_job(text, text, integer, text, text, jsonb) TO service_role;

REVOKE ALL ON FUNCTION public.claim_next_lane_job(text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_lane_job(text, text, integer) TO service_role;

REVOKE ALL ON FUNCTION public.finish_lane_job(bigint, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_lane_job(bigint, text, text, boolean) TO service_role;
