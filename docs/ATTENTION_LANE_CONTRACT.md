# Attention lane contract and lifecycle observability (2026-12-23 11:35 PM CT)

Rule source: Sai, 2026-12-23 11:23 PM CT. Make the system fully event-driven. No new pollers, crons, or daemons.
This file records the lane contract because the repo copy of shared_config.yaml is the sanitized template. The live contract is in /workspace/h1b_system/shared_config.yaml under attention_clear_contract.downstream_lane_contract and attention_lifecycle_observability.

## Lane contract (TsentaBot, ApplyEngine)

1. At the start of every run woken by the "Attention webhook resume" webhook, and any other run, call:
   `python3 /workspace/h1b_system/scripts/h1b_db.py claim-resume --owner <tsenta|applyengine> --limit 5`
   REST: `POST /rest/v1/rpc/claim_attention_resume` body `{"p_lane":"<lane>","p_limit":5,"p_stale_minutes":30}`.
   Optional preview: `h1b_db.py resume-ready --owner <lane>` or `GET /rest/v1/v_attention_ready_to_resume`.
2. Finish every returned item using its `answer_text`. Braintrust and any requires_human_words item resume only when answered_by is Sai.
3. Record completion by setting `jobs.status` to `submitted`, `skipped`, or `failed` (`h1b_db.py update`). Triggers resolve the attention item and stamp the lifecycle.
4. If the lane cannot finish, call `h1b_db.py release-resume --attention-id <id> --fingerprint <fp> [--reopen-for-sai]`.
5. Record every hold as `jobs.status='held'`. A hold written only in jobs.notes is auto-promoted by `jobs_05_promote_notes_hold`. A hold written only to tracker.csv is invisible to Postgres; also write jobs, or run `h1b_db.py sync-tracker-holds` right after the tracker write.

## Observability

- `GET /rest/v1/v_attention_lifecycle`: one row per attention item with first_wake_at, cleared_wake_at, last_wake_delivery, ready_at, claimed_at, lane, finished_at, finish_status, minute deltas, lifecycle_stage.
- `GET /rest/v1/v_attention_webhook_delivery`: one row per webhook event with http_status and delivery_outcome joined from net._http_response.
- Details and trigger list: docs/TRIGGERS.md, section "JOB-75 additions".

## SQL applied to Supabase kbfncgvdhlehlqdjirif

- docs/sql/2026-12-24_job75_event_driven_lifecycle_and_notes_hold.sql
- docs/sql/2026-12-24_job75_fix_notes_hold_promotion_on_leave_held.sql
