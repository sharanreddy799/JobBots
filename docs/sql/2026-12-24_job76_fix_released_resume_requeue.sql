-- JOB-76 fix: a released resume (attention back to ready_to_resume, job back to held) re-enters the resume queue at its original seq.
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
REVOKE ALL ON FUNCTION public.attention_resume_enqueue(text) FROM PUBLIC, anon, authenticated;
