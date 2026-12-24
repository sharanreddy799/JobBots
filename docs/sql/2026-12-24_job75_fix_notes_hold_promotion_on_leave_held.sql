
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
  -- A job leaving 'held' (claim, submit, skip, release) is never re-promoted,
  -- even if its older notes still mention the hold.
  IF TG_OP = 'UPDATE' AND OLD.status = 'held' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.notes IS NOT DISTINCT FROM OLD.notes AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  -- Only the newest note segment (after the last ' | ') counts, so stale hold text
  -- earlier in the notes does not re-hold a job.
  seg := btrim(regexp_replace(coalesce(NEW.notes, ''), '^.*\|', ''));
  IF seg ~* '^(held|hold|on hold|hold_sai|pending_submit_review|needs_sai)([^a-z]|$)' THEN
    NEW.status := 'held';
    NEW.notes := coalesce(NEW.notes, '') || ' | Auto-promoted to held by jobs_05_promote_notes_hold (hold recorded in notes only).';
  END IF;
  RETURN NEW;
END;
$fn$;
