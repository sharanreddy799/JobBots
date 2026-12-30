-- 2026-12-29 SYS-18: wake the owning lane when an approved hold enters the attention resume queue.
-- Event-driven only (AFTER INSERT OR UPDATE trigger + pg_net). No poller, cron, or daemon.
-- Sai authorized 2026-12-29 3:19 PM PT: "You can add it and update on git".
-- Reuses public.lane_webhook_endpoints (URL, Vault secret name, X-Lane-Signature HMAC) exactly as
-- notify_lane_queue_webhook() does for lane_job_queued.

-- 1. Dedupe / observability columns on the resume queue.
ALTER TABLE public.attention_resume_queue
  ADD COLUMN IF NOT EXISTS woke_at timestamptz,
  ADD COLUMN IF NOT EXISTS wake_request_id bigint,
  ADD COLUMN IF NOT EXISTS wake_status text,
  ADD COLUMN IF NOT EXISTS wake_count integer NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.attention_resume_queue.woke_at IS
  'When the owning lane was last sent a resume_ready webhook for the current queued episode. NULL = not yet woken for this episode; reset when the row leaves queued.';

-- 2. Placeholder guard: a held job whose notes or attention text still contain "[Sai to add"
--    must not be claimable. Returns true when the resume must stay with Sai.
CREATE OR REPLACE FUNCTION public.attention_resume_has_placeholder(p_attention_id text, p_fingerprint text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.jobs j
     WHERE j.fingerprint = p_fingerprint
       AND coalesce(j.notes, '') LIKE '%[Sai to add%'
  ) OR EXISTS (
    SELECT 1 FROM public.attention_items a
     WHERE a.id = p_attention_id
       AND (coalesce(a.summary, '') LIKE '%[Sai to add%'
            OR coalesce(a.question, '') LIKE '%[Sai to add%')
  );
$function$;

-- BEFORE INSERT OR UPDATE: refuse to let a placeholder row sit in state 'queued'.
CREATE OR REPLACE FUNCTION public.attention_resume_queue_placeholder_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.state = 'queued'
     AND public.attention_resume_has_placeholder(NEW.attention_id, NEW.job_fingerprint) THEN
    NEW.state := 'removed';
    NEW.removed_reason := 'placeholder_[Sai to add';
  END IF;

  -- Episode tracking: once a row leaves 'queued', the next entry into 'queued' may wake again.
  IF TG_OP = 'UPDATE' AND OLD.state = 'queued' AND NEW.state <> 'queued' THEN
    NEW.woke_at := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS attention_resume_queue_05_placeholder_guard ON public.attention_resume_queue;
CREATE TRIGGER attention_resume_queue_05_placeholder_guard
BEFORE INSERT OR UPDATE ON public.attention_resume_queue
FOR EACH ROW
EXECUTE FUNCTION public.attention_resume_queue_placeholder_guard();

-- BEFORE INSERT OR UPDATE on attention_items: an approval that would make the item ready_to_resume
-- is kept waiting on Sai while a placeholder remains, so the resume queue never receives it.
CREATE OR REPLACE FUNCTION public.attention_items_placeholder_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_fp text;
BEGIN
  IF NEW.resume_state = 'ready_to_resume'
     AND coalesce(NEW.source, '') <> 'backfill_parked' THEN
    IF coalesce(NEW.summary, '') LIKE '%[Sai to add%'
       OR coalesce(NEW.question, '') LIKE '%[Sai to add%'
       OR EXISTS (
         SELECT 1 FROM public.jobs j
          WHERE coalesce(j.notes, '') LIKE '%[Sai to add%'
            AND public.attention_job_matches(NEW.job_ids, NEW.job_fingerprints, j.fingerprint, j.job_id, j.apply_url)
       ) THEN
      NEW.needs_sai := true;
      NEW.status := 'open';
      NEW.resume_state := 'waiting_on_sai';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS attention_items_20_placeholder_guard ON public.attention_items;
CREATE TRIGGER attention_items_20_placeholder_guard
BEFORE INSERT OR UPDATE ON public.attention_items
FOR EACH ROW
EXECUTE FUNCTION public.attention_items_placeholder_guard();

-- 3. Wake the owning lane.
CREATE OR REPLACE FUNCTION public.notify_resume_ready_lane_webhook()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'extensions', 'vault', 'net'
AS $function$
DECLARE
  v_lane text;
  v_ep public.lane_webhook_endpoints%ROWTYPE;
  v_secret text;
  v_payload jsonb;
  v_headers jsonb;
  v_ts text;
  v_sig text;
  v_req bigint;
  v_delivery text;
  v_job_status text;
BEGIN
  IF NEW.state <> 'queued' THEN
    RETURN NEW;
  END IF;
  -- Only when the row enters 'queued' (insert as queued, or update from another state).
  IF TG_OP = 'UPDATE' AND OLD.state = 'queued' THEN
    RETURN NEW;
  END IF;
  -- At most one wake per queued episode.
  IF NEW.woke_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.attention_id LIKE 'job-hold-backfill-%' THEN
    RETURN NEW;
  END IF;

  SELECT j.status INTO v_job_status FROM public.jobs j WHERE j.fingerprint = NEW.job_fingerprint;

  v_lane := lower(trim(coalesce(NEW.lane, '')));
  IF v_lane IN ('tsentabot') THEN v_lane := 'tsenta'; END IF;
  IF v_lane IN ('ae') THEN v_lane := 'applyengine'; END IF;

  IF v_lane NOT IN ('tsenta', 'applyengine') THEN
    UPDATE public.attention_resume_queue SET wake_status = 'skipped_unknown_lane' WHERE seq = NEW.seq;
    INSERT INTO public.attention_webhook_events (source_table, event, row_id, new_status, delivery, lead_uuid)
    VALUES ('attention_resume_queue', 'resume_ready', NEW.attention_id, NEW.state, 'skipped_unknown_lane', NEW.lead_uuid);
    RETURN NEW;
  END IF;

  IF public.attention_resume_has_placeholder(NEW.attention_id, NEW.job_fingerprint) THEN
    UPDATE public.attention_resume_queue SET wake_status = 'skipped_placeholder' WHERE seq = NEW.seq;
    INSERT INTO public.attention_webhook_events (source_table, event, row_id, new_status, delivery, lead_uuid)
    VALUES ('attention_resume_queue', 'resume_ready', NEW.attention_id, NEW.state, 'skipped_placeholder', NEW.lead_uuid);
    RETURN NEW;
  END IF;

  SELECT * INTO v_ep
    FROM public.lane_webhook_endpoints
   WHERE lane = v_lane
     AND enabled = true
     AND webhook_url IS NOT NULL
     AND length(trim(webhook_url)) > 0;

  IF NOT FOUND THEN
    UPDATE public.attention_resume_queue SET wake_status = 'skipped_endpoint_disabled' WHERE seq = NEW.seq;
    INSERT INTO public.attention_webhook_events (source_table, event, row_id, new_status, delivery, lead_uuid)
    VALUES ('attention_resume_queue', 'resume_ready', NEW.attention_id, NEW.state, 'skipped_endpoint_disabled', NEW.lead_uuid);
    RETURN NEW;
  END IF;

  SELECT decrypted_secret INTO v_secret
    FROM vault.decrypted_secrets
   WHERE name = v_ep.vault_secret_name
   LIMIT 1;

  IF v_secret IS NULL OR length(v_secret) = 0 THEN
    RAISE WARNING 'notify_resume_ready_lane_webhook: vault secret % missing for lane %; queue seq=%',
      v_ep.vault_secret_name, v_lane, NEW.seq;
    UPDATE public.attention_resume_queue SET wake_status = 'skipped_missing_secret' WHERE seq = NEW.seq;
    INSERT INTO public.attention_webhook_events (source_table, event, row_id, new_status, delivery, lead_uuid)
    VALUES ('attention_resume_queue', 'resume_ready', NEW.attention_id, NEW.state, 'skipped_missing_secret', NEW.lead_uuid);
    RETURN NEW;
  END IF;

  v_payload := jsonb_build_object(
    'event', 'resume_ready',
    'event_type', 'resume_ready',
    'attention_id', NEW.attention_id,
    'job_fingerprint', NEW.job_fingerprint,
    'fingerprint', NEW.job_fingerprint,
    'lane', v_lane,
    'lead_uuid', NEW.lead_uuid,
    'resume_queue_seq', NEW.seq,
    'job_status', v_job_status,
    'occurred_at', now()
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
    v_delivery := CASE WHEN v_req IS NULL THEN 'error' ELSE 'queued' END;
  EXCEPTION WHEN OTHERS THEN
    v_req := NULL;
    v_delivery := 'error';
    RAISE WARNING 'notify_resume_ready_lane_webhook: http_post failed for lane=% seq=%: %', v_lane, NEW.seq, left(SQLERRM, 200);
  END;

  UPDATE public.attention_resume_queue
     SET woke_at = CASE WHEN v_req IS NOT NULL THEN now() ELSE woke_at END,
         wake_request_id = v_req,
         wake_status = v_delivery,
         wake_count = wake_count + CASE WHEN v_req IS NOT NULL THEN 1 ELSE 0 END
   WHERE seq = NEW.seq;

  INSERT INTO public.attention_webhook_events (source_table, event, row_id, new_status, request_id, delivery, lead_uuid)
  VALUES ('attention_resume_queue', 'resume_ready', NEW.attention_id, v_lane, v_req, v_delivery, NEW.lead_uuid);

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS attention_resume_queue_20_wake_lane ON public.attention_resume_queue;
CREATE TRIGGER attention_resume_queue_20_wake_lane
AFTER INSERT OR UPDATE ON public.attention_resume_queue
FOR EACH ROW
WHEN (NEW.state = 'queued')
EXECUTE FUNCTION public.notify_resume_ready_lane_webhook();

-- 4. Privileges: match the other queue objects (service_role only).
REVOKE ALL ON FUNCTION public.attention_resume_has_placeholder(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attention_resume_queue_placeholder_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.attention_items_placeholder_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_resume_ready_lane_webhook() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.attention_resume_has_placeholder(text, text) TO service_role;
