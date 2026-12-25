-- New-job lead webhook (SYS-7, 2026-12-24)
-- Fires only for genuine new, unowned leads and posts a signed webhook to the
-- "New job lead webhook router" routine (new-job-lead-webhook-router).
-- Signing secret: Supabase Vault name new_job_webhook_secret (value never stored here).
-- Note: public.jobs primary key is "fingerprint" (there is no job_fingerprint column).
-- The payload exposes it as job_fingerprint.

CREATE OR REPLACE FUNCTION public.notify_new_job_webhook()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = public, extensions, net, vault
AS $function$
DECLARE
  v_secret text;
  v_payload_jsonb jsonb;
  v_ts text;
  v_sig text;
  v_req_id bigint;
  v_delivery text;
  v_old text;
BEGIN
  -- Only unowned rows that are 'new'.
  IF NEW.status IS DISTINCT FROM 'new' OR NEW.owner IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Status did not change into 'new': ignore (no churn wakes).
    IF OLD.status IS NOT DISTINCT FROM 'new' THEN
      RETURN NEW;
    END IF;
    -- A claim released back to 'new' only counts when the notes say released.
    IF OLD.status = 'claimed' AND coalesce(NEW.notes, '') NOT ILIKE '%released%' THEN
      RETURN NEW;
    END IF;
  END IF;

  -- Suppressions: historical backfill, personal blacklist, explicit opt-out.
  IF coalesce(NEW.notes, '') ILIKE 'backfill:%'
     OR coalesce(NEW.company, '') ILIKE '%auger%'
     OR coalesce(NEW.notes, '') ILIKE '%[no-webhook]%' THEN
    RETURN NEW;
  END IF;

  -- Dedupe: one job_new webhook per fingerprint per 5 minutes.
  IF EXISTS (
    SELECT 1 FROM public.attention_webhook_events e
    WHERE e.event = 'job_new'
      AND e.row_id = NEW.fingerprint
      AND e.created_at > now() - interval '5 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  v_old := CASE WHEN TG_OP = 'UPDATE' THEN OLD.status ELSE NULL END;

  v_payload_jsonb := jsonb_build_object(
    'event', 'job_new',
    'source_table', 'jobs',
    'job_fingerprint', NEW.fingerprint,
    'company', NEW.company,
    'title', NEW.title,
    'ats', NEW.ats,
    'apply_url', NEW.apply_url,
    'status', NEW.status,
    'old_status', v_old,
    'occurred_at', now()
  );

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'new_job_webhook_secret'
  LIMIT 1;

  IF v_secret IS NULL OR length(v_secret) = 0 THEN
    v_delivery := 'skipped_missing_secret';
    v_req_id := NULL;
  ELSE
    BEGIN
      -- pg_net sends body as convert_to(body::text, 'UTF8'), so sign jsonb::text.
      v_ts := floor(extract(epoch FROM clock_timestamp()))::bigint::text;
      v_sig := encode(
        extensions.hmac(
          convert_to(v_ts || '.' || v_payload_jsonb::text, 'utf8'),
          convert_to(v_secret, 'utf8'),
          'sha256'
        ),
        'hex'
      );
      SELECT net.http_post(
        url := 'https://api2.cursor.sh/automations/webhook/353a1107-da8b-5600-8a44-c5d3bc051ee9',
        body := v_payload_jsonb,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'X-JobBots-Signature', 't=' || v_ts || ',v1=' || v_sig
        )
      ) INTO v_req_id;
      v_delivery := 'queued';
    EXCEPTION WHEN OTHERS THEN
      -- Never block the job insert/update because the webhook could not be queued.
      v_delivery := 'error';
      v_req_id := NULL;
    END;
  END IF;

  INSERT INTO public.attention_webhook_events
    (source_table, event, row_id, old_status, new_status, request_id, delivery)
  VALUES
    ('jobs', 'job_new', NEW.fingerprint, v_old, NEW.status, v_req_id, v_delivery);

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_new_job_webhook() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS jobs_25_new_lead_webhook ON public.jobs;
CREATE TRIGGER jobs_25_new_lead_webhook
  AFTER INSERT OR UPDATE OF status ON public.jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_new_job_webhook();
