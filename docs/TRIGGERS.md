# Database triggers for attention and job holds

Updated 2026-12-23 9:55 PM CT. Source of truth for the live trigger behavior is Supabase project `kbfncgvdhlehlqdjirif` (Outreach Project). This doc is the guide for bots and future agents.

Do not create periodic poller routines, crons, or daemons. Sai's rule since 2026-12-23 8:10 PM CT: only trigger-based wakeups. The JobOps routine "Attention items resume poller" stays paused.

SystemObserver is the only user-facing bot. Triggers and the webhook routine must not message Sai.

## What exists now

Four triggers, all enabled:

| Trigger | Table | Timing | Function | Purpose |
|---|---|---|---|---|
| `attention_items_10_enforce_contract` | `attention_items` | BEFORE INSERT OR UPDATE | `attention_items_enforce_contract` | Computes `resume_state`, stamps `updated_at` and `answered_at`, fills `job_fingerprints`, and marks prompts that need Sai's own words. |
| `attention_items_webhook` | `attention_items` | AFTER INSERT OR UPDATE | `notify_attention_webhook` | Wakes the webhook routine when an item opens or is cleared. |
| `jobs_10_sync_attention_on_hold` | `jobs` | AFTER INSERT OR UPDATE OF status | `sync_job_hold_to_attention` | When a job enters `held`, creates or links an `attention_items` row. When linked jobs are all `submitted` or `skipped`, resolves the item. |
| `jobs_20_status_webhook` | `jobs` | AFTER INSERT OR UPDATE OF status | `notify_attention_webhook` | Wakes the webhook routine only when a job enters or leaves `held`. |

Supporting objects:

- View `v_attention_ready_to_resume`: items a lane may resume.
- `claim_attention_resume(p_lane, p_limit, p_stale_minutes)`: claims ready items with `FOR UPDATE SKIP LOCKED`. Claims older than 30 minutes can be taken again.
- `release_attention_claim(...)`: releases a claim, optionally reopening the item for Sai.
- `attention_job_matches(...)` and `attention_resolve_fingerprints(...)`: link attention items to jobs by fingerprint, job id, or apply URL.
- Table `attention_webhook_events`: one row per webhook attempt (`source_table`, `event`, `row_id`, `old_status`, `new_status`, `request_id`, `delivery`).
- CLI: `python3 /workspace/h1b_system/scripts/h1b_db.py resume-ready|claim-resume|release-resume`.

The webhook target is the routine "Attention webhook resume" (`attention-webhook-resume`). It runs `/workspace/h1b_system/scripts/poll_attention_resolutions.py`, which rewrites `/workspace/h1b_system/user_blockers.json` from `attention_items` and writes `/workspace/h1b_system/attention_resume_queue.json`. It queues resume work. It does not submit applications.

The bearer secret is stored in Supabase Vault under the name `attention_webhook_bearer`. Never print it, copy it into docs, or commit it.

## How they work

### Contract trigger

`attention_items_enforce_contract` runs before the row is saved, so later triggers see the computed `resume_state`.

`resume_state` is one of: `waiting_on_sai`, `ready_to_resume`, `blocked_no_answer`, `claimed`, `completed`, `parked`, `dismissed`.

- `status = dismissed` becomes `dismissed`.
- `amazon-identity-verification` stays `parked`.
- `needs_sai = true` becomes `waiting_on_sai`.
- `status = resolved` with no linked job still `held` becomes `completed`.
- A cleared item with no usable `answer_text` becomes `blocked_no_answer` and is not resumed.
- A cleared item with a usable answer becomes `ready_to_resume`, unless it is already `claimed`.
- If `requires_human_words` is true (Braintrust, or a prompt that says "DO NOT use AI" or "own words"), the answer is usable only when `answer_text` is non-empty and `answered_by` is `Sai`.

### Hold capture

`sync_job_hold_to_attention` runs when a job is inserted as `held`, or updated into `held`.

- Rows whose `notes` start with `backfill:` are ignored, so historical imports do not open new attention items.
- If an open, held, or dismissed attention item already covers the job, the trigger only adds the fingerprint and job id.
- Otherwise it upserts `id = 'job-hold-' || left(fingerprint, 16)` with `needs_sai = true`, `status = open`, `source = jobs_trigger`. A resolved item with that id is reopened.
- It sets `app.skip_job_webhook_for_fp` so the jobs webhook does not also send `job_held` for the same fingerprint. The attention insert sends `attention_opened` instead.
- When a job changes to `submitted` or `skipped`, matching open or held attention items are resolved if every linked job is finished. Amazon identity verification is excluded.

A hold written only to `tracker.csv`, without `jobs.status = 'held'`, does not fire this trigger. Postgres cannot see that file.

### Webhook trigger

`notify_attention_webhook` posts with `pg_net` (`net.http_post`) and records the attempt in `attention_webhook_events`.

On `attention_items`:

- `attention_opened`: insert with `needs_sai = true` and `status = open`, or an update that turns `needs_sai` on while status is `open`.
- `attention_cleared`: `needs_sai` becomes false, status becomes `resolved`, `resume_state` becomes `ready_to_resume`, or `answer_text` is set while `needs_sai` is false.
- Parked Amazon and dismissed rows do not fire.
- `app.skip_attention_webhook = on` suppresses the call for that transaction.

On `jobs`:

- `job_held`: insert with status `held`, or an update into `held`.
- `job_left_hold`: an update out of `held`.
- Other status changes, including `new` to `claimed`, do not fire.
- `backfill:` notes do not fire.

If the Vault secret is missing, the event is logged as `skipped_missing_secret` and no HTTP call is made.

## How to add a new trigger

1. Decide the event in data, not in a schedule. Name the table, the columns, and the exact transition.
2. Write a trigger function that returns quickly, ignores irrelevant changes, and does not submit applications or message anyone.
3. If the event should wake a bot, reuse `notify_attention_webhook` only when the payload shape already fits. Otherwise add a narrow function that posts the same way: read `attention_webhook_bearer` from Vault, call `net.http_post`, and insert a row into `attention_webhook_events`.
4. Attach it as `AFTER INSERT OR UPDATE OF <columns>` for status-like fields, or `BEFORE INSERT OR UPDATE` when the function must rewrite the row.
5. Make it idempotent. Use a deterministic id, `ON CONFLICT`, and a guard so the same transition does not enqueue twice.
6. Test with a temporary row, confirm `attention_webhook_events.delivery = 'queued'` and HTTP 200, then delete the test row.
7. Record the trigger here and in `config/supabase_ontology.yaml`, and commit to `sharanreddy799/JobBots` on the current monthly branch (`month-2026-12`).

Example shape, not a live migration:

```sql
CREATE TRIGGER example_status_webhook
AFTER INSERT OR UPDATE OF status ON public.some_table
FOR EACH ROW
EXECUTE FUNCTION public.notify_attention_webhook();
```

Only do this if `notify_attention_webhook` already handles `some_table`. It currently handles only `attention_items` and `jobs`.

## Patterns for future triggers

- **Status transition, not every update.** Compare `OLD.status` and `NEW.status`, and fire only for the transitions that matter. The jobs webhook ignores `new` <-> `claimed` churn for this reason.
- **Capture the hold in the database.** If a lane holds an application, set `jobs.status = 'held'`. Do not leave the hold only in `tracker.csv`, `claims.jsonl`, or notes.
- **One event per real change.** If one trigger already creates the attention row, suppress the duplicate webhook, as `app.skip_job_webhook_for_fp` does.
- **Skip historical imports.** Ignore rows marked `backfill:` unless a deliberate backfill is requested.
- **Structured answers.** Put the answer in `answer_text`, with `answered_by` and `answer_source`. Do not rely on free text in `summary`.
- **Claim before acting.** Lanes should read `v_attention_ready_to_resume` and claim with `claim_attention_resume` at the start of their own run. Do not add a poller to make them notice.
- **Keep secrets in Vault.** Reference the secret by name only.
- **Log delivery.** Every webhook attempt should land in `attention_webhook_events` so a missed wake can be checked without a poller.

## Known gaps as of 2026-12-23 9:55 PM CT

1. TsentaBot and ApplyEngine have not been changed to call `claim-resume`. The contract is in `shared_config.yaml`, but those lanes do not call it yet.
2. A hold written only to `tracker.csv` still bypasses the database trigger.
3. Older held jobs whose notes start with `backfill:` were not backfilled into `attention_items`. At this check, 280 held jobs had no covering attention item. All 280 have `backfill:` notes, and none were updated on or after 2026-12-22.

## Communication attention path (added 2026-12-23 10:21 PM CT)

Event-driven, no poller. AlertSubscriber routine "Recruiter and Tsenta attention intake" (`recruiter-and-tsenta-attention-intake`) wakes when new mail reaches `saikaram2008@gmail.com`, `saisharank2008@gmail.com`, or `sharanreddy799@gmail.com`, and only if a classifier judges the sender and subject to be a recruiter reply, interview invite, request for more information, or Tsenta message that needs action. The run reads that one message, skips digests, receipts, rejections, codes, and marketing, and otherwise records it with:

`python3 /workspace/h1b_system/intake/record_communication_attention.py --kind recruiter_email|tsenta_message --account <inbox> --message-id <gmail message id> --summary "..."`

The script inserts `public.attention_items` with `needs_sai=true`, `status=open`, `source=gmail_trigger`. Ids are `recruiter-<account>-<message id>` or `tsenta-<account>-<message id>`, so a repeat does not reopen a resolved item. The insert fires the existing `attention_opened` webhook. The routine delivers to no one and does not message Sai. SystemObserver surfaces the item from `attention_items` / `user_blockers.json`. These rows have no linked jobs, so they are not application-resume work.

A setup test row `recruiter-jobs-alertsubscribertest1223` was inserted, fired `attention_opened`, and was later removed. Deleting a row does not fire the webhook, so the mirror was regenerated with `poll_attention_resolutions.py`.

## Updates (2026-12-23 11:30 PM CT — Event-Driven Hardening & Observability)

### 1. Database-side claim/resume bridge (closes direct-claim loophole)
- Preferred contract: TsentaBot and ApplyEngine call `python3 /workspace/h1b_system/scripts/h1b_db.py claim-resume --owner <tsenta|applyengine>` to atomically claim ready resumes (and `release-resume` if they cannot finish).
- Safety net in `sync_job_hold_to_attention`:
  - **Branch C (`held -> claimed`)**: If a bot updates `jobs.status` directly from `held` to `claimed` without calling `claim_attention_resume`, the trigger automatically updates the linked `ready_to_resume` (or stale `claimed`) `attention_items` row to `resume_state='claimed'`, stamps `claimed_by` / `claimed_at`, and logs `claimed_via_jobs_status`.
  - **Branch D (`claimed -> held`)**: If a job drops back from `claimed` to `held` outside `release_attention_claim`, the trigger releases the active claim and logs `returned_to_held`.
  - **Branch B (`submitted` / `skipped`)**: Auto-resolves linked `attention_items` when all linked jobs are finished AND logs `completed_submitted` or `completed_skipped`.

### 2. Webhook delivery & resume-outcome observability
- Additive columns on `public.attention_webhook_events`: `http_status`, `run_uuid`, `error_msg`, `delivery_checked_at`, `outcome`, `outcome_job_fingerprint`, `outcome_job_status`, `outcome_notes`, `outcome_at`.
- Append-only audit table `public.attention_resume_outcomes` (RLS enabled) recording every claim, release, and final job outcome (`claimed_via_rpc`, `claimed_via_jobs_status`, `released_to_ready`, `reopened_for_sai`, `returned_to_held`, `completed_submitted`, `completed_skipped`).
- RPC `public.reconcile_webhook_delivery()` (service_role only): reconciles `pg_net` (`net._http_response`) HTTP status codes and Cursor automation `runUuid` values into `attention_webhook_events`, updating `delivery` from `queued` to `delivered` or `failed`. Called automatically on every webhook wake by `poll_attention_resolutions.py` (no poller).
- View `public.v_attention_webhook_observability` (`security_invoker = true`): joins `attention_webhook_events`, `attention_items`, and `jobs` for one-query end-to-end wake-to-application visibility.
- CLI: `python3 /workspace/h1b_system/scripts/h1b_db.py webhook-status --limit 20`.

### 3. Historical backfill & `tracker.csv` hold sync
- All 280 historical `backfill:%` held jobs in `public.jobs` are linked in `public.attention_items` as parked (`status='held'`, `needs_sai=false`, `resume_state='parked'`, `source='backfill_parked'`), including Amazon roles (Amazon stays parked and never marked `needs_sai=true`). Zero unlinked held jobs remain.
- Because `/workspace/job-tracker/tracker.csv` is a flat file, holds should always be written to `public.jobs` (`status='held'`) so `jobs_10_sync_attention_on_hold` fires directly. For any legacy writer that appends a hold to `tracker.csv`, call `python3 /workspace/h1b_system/scripts/h1b_db.py sync-tracker-holds` immediately on write (one-shot, no polling).

## JOB-75 additions (2026-12-23 11:35 PM CT)

### Notes-only holds
`jobs_05_promote_notes_hold` (BEFORE INSERT OR UPDATE OF notes, status ON jobs) sets `status='held'` when a job is `new` or `claimed` and the newest note segment (after the last ` | `) starts with held, hold, on hold, hold_sai, pending_submit_review, or needs_sai. It never acts on `backfill:` rows and never re-promotes a job that is leaving `held`, so claims and submits are not reverted. The promoted row then goes through `jobs_10_sync_attention_on_hold`, which creates the attention item.

Because a BEFORE trigger can change `NEW.status` without `status` being named in the UPDATE, `jobs_10_sync_attention_on_hold` and `jobs_20_status_webhook` now fire on AFTER INSERT OR UPDATE (any column). Both functions still act only on real status transitions.

### Historical backfill holds
The 280 held jobs whose notes start with `backfill:` now have parked attention items `job-hold-backfill-<fp16>` (`status='held'`, `needs_sai=false`, `resume_state='parked'`, `source='backfill_parked'`). They were inserted with `app.skip_attention_webhook=on`, so no webhook fired. They are not claimable and `poll_attention_resolutions.py` leaves them out of `user_blockers.json` and `attention_resume_queue.json`. Every held job now has an attention item.

### Lane contract
TsentaBot and ApplyEngine must call `python3 /workspace/h1b_system/scripts/h1b_db.py claim-resume --owner <tsenta|applyengine> --limit 5` at the start of every run woken by the webhook, finish each returned item, and record completion by setting `jobs.status` to `submitted`, `skipped`, or `failed`. If they cannot finish, call `h1b_db.py release-resume --attention-id <id> --fingerprint <fp> [--reopen-for-sai]`. Direct REST equivalents: `POST /rest/v1/rpc/claim_attention_resume` with `{p_lane, p_limit, p_stale_minutes}` and `GET /rest/v1/v_attention_ready_to_resume`.

### Lifecycle observability
- Table `attention_resume_lifecycle`: `first_wake_at`, `cleared_wake_at`, `ready_at`, `claimed_at`, `claimed_by`, `claim_count`, `released_at`, `finished_at`, `finish_status`, `finish_fingerprint`. Stamped by triggers `attention_webhook_events_lifecycle` (wake), `attention_items_30_lifecycle` (ready, claimed, released, completed), and `jobs_30_lifecycle_finish` (submitted, skipped, failed after a claim).
- View `v_attention_webhook_delivery`: joins `attention_webhook_events` to `net._http_response` and computes `delivery_outcome`, so delivery is visible without calling `reconcile_webhook_delivery()`.
- View `v_attention_lifecycle`: one row per attention item with wake, delivery, claim, finish timestamps, minute deltas, and `lifecycle_stage`.
- Both views and the lifecycle table are revoked from anon and authenticated.

Tested 11:28 PM and 11:32 PM CT with temporary rows (notes-only hold, clear, claim-resume, submitted, then failed). Delivery was HTTP 200 and every lifecycle stamp was set. Test rows, events, and outcomes were deleted afterwards.

## JOB-76 additions (2026-12-24 2:00 AM CT): queues and latency metrics

Rule (Sai, 2026-12-24 1:51 AM CT): do not backfill the older held jobs; leave them as is. Nothing below reads or writes the 280 `source='backfill_parked'` attention items.

### JobOps request queue
- Table `public.jobops_request_queue`: `id` bigserial (FIFO), `priority` (higher first, then id), `status` queued | claimed | done | failed | cancelled, `dedupe_key` (unique among open rows), claim fields, `result`.
- `enqueue_jobops_request(p_kind, p_request_text, p_source, p_requested_by, p_payload, p_priority, p_dedupe_key)` returns the existing open row when the dedupe key matches.
- `claim_jobops_requests(p_worker, p_limit, p_stale_minutes)` claims in order with FOR UPDATE SKIP LOCKED and reclaims claims older than `p_stale_minutes` (default 60).
- `finish_jobops_request(p_id, p_status, p_result)`; `p_status='queued'` requeues.
- CLI: `h1b_db.py request-enqueue | request-claim | request-finish | request-list | queue-mirror`. Mirror: `/workspace/h1b_system/queue/jobops_request_queue.json`.

### Attention resume queue
- Table `public.attention_resume_queue`: one row per (attention_id, job_fingerprint), `seq` = FIFO position by the time the item became `ready_to_resume`, `state` queued | claimed | done | removed.
- Trigger `attention_items_40_resume_queue` (AFTER INSERT OR UPDATE ON attention_items): ready_to_resume enqueues linked held jobs; claimed marks claimed; completed marks done; waiting/blocked/parked/dismissed marks removed. Skips `source='backfill_parked'`.
- Trigger `jobs_40_resume_queue` (AFTER INSERT OR UPDATE OF status ON jobs): submitted/skipped/failed marks done; held re-enqueues if the attention item is ready (released claims keep their seq); direct held->claimed marks claimed. Skips notes `backfill:%`.
- `claim_attention_resume(p_lane, p_limit, p_stale_minutes)` keeps its signature and result, but now selects from the queue in `seq` order with FOR UPDATE SKIP LOCKED, filtered by lane, with stale (>30 min) recovery.
- View `v_attention_resume_queue`: queued items with `position` (1 = next). CLI preview: `h1b_db.py resume-queue [--owner lane]`.
- Fix applied during testing (`docs/sql/2026-12-24_job76_fix_released_resume_requeue.sql`): a released claim (attention back to ready_to_resume, job back to held) re-enters the queue at its original seq.

### Latency metrics
- `jobs.posted_at_precision` (nullable text) added; adding it did not rewrite rows.
- Table `public.job_latency_metrics` (PK job_fingerprint): posted/detected/applied timestamps, precision and its source, `latency_post_to_apply_min`, `latency_detect_to_apply_min`, status fields (`computed`, `unknown_no_posted_at`, `unknown_precision_not_exact`, `unknown_no_applied_at`, `invalid_*`), `recorded_by`.
- Trigger `jobs_50_latency_metrics` (AFTER INSERT OR UPDATE OF status, applied_at, posted_at, detected_at, posted_at_precision ON jobs) records the row when status is `submitted`. It never invents timestamps and never overwrites a recorded `applied_at`. post->apply only when precision = `exact` and posted_at <= applied_at.
- Views `v_job_latency_overall` and `v_job_latency_summary` (last_7d/older by owner). CLI: `h1b_db.py latency-metrics` writes `/workspace/h1b_system/metrics/application_latency_summary.json`.
- History: 3,337 already-submitted rows were copied read-only into the metrics table with precision looked up from tracker.csv / early_matches. jobs rows were not modified.
- All new tables, views, and functions are revoked from anon/authenticated and granted to service_role only.

Tested with disposable `job76test-*` rows (request FIFO + dedupe + finish/requeue; resume order 2,1,3 by ready time; lane filtering; release and reclaim; latency cases exact / day / no posted_at / posted_at without precision / no applied_at). All test rows were deleted. The 280 backfill_parked attention rows and the 280 backfill held jobs had identical row hashes and updated_at before and after.

## New-job lead webhook (2026-12-24 8:51 PM CT)

Closes the gap where a job inserted with `status='new'` woke nobody.

| Trigger | Table | Timing | Function | Purpose |
|---|---|---|---|---|
| `jobs_25_new_lead_webhook` | `jobs` | AFTER INSERT OR UPDATE OF status | `notify_new_job_webhook` | Sends a signed `job_new` webhook when a genuine new, unowned lead lands. |

- Receiver: routine "New job lead webhook router" (`new-job-lead-webhook-router`), muted, no poller. URL `https://api2.cursor.sh/automations/webhook/353a1107-da8b-5600-8a44-c5d3bc051ee9`.
- Auth: header `X-JobBots-Signature: t=<unix_seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`. The body is `jsonb::text`, which is exactly what pg_net sends.
- Signing secret: Supabase Vault name `new_job_webhook_secret`. Never print or commit the value.
- `public.jobs` key column is `fingerprint`. The payload carries it as `job_fingerprint`.
- Fires only when `NEW.status='new'` and `NEW.owner IS NULL`, and on UPDATE only when the status changed into `new`. A `claimed -> new` change fires only if the notes contain "released".
- Skips notes starting with `backfill:`, company matching Auger, and notes containing `[no-webhook]`.
- Dedupe: skips if a `job_new` event for the same fingerprint was logged in the last 5 minutes.
- Logs each attempt to `attention_webhook_events` (`source_table='jobs'`, `event='job_new'`, `row_id=<fingerprint>`). `reconcile_webhook_delivery()` fills `http_status`, `run_uuid`, and `delivery`.
- Migration: `docs/migration_job_new_webhook.sql`.
- Router script: `python3 /workspace/h1b_system/scripts/route_new_job.py --fingerprint <fp> [--dry-run]` or `--all-unrouted [--dry-run]`. It skips missing rows, non-`new` rows, owned rows, `test-` fingerprints, `backfill:` rows, `[no-webhook]`, Auger, and contract/C2C/1099 roles. Lane: ApplyEngine when notes mention ApplyEngine or ATS_NOT_SUPPORTED, or ats is amazon, email, or on `ats_support.not_supported`; otherwise TsentaBot. Unless `--dry-run`, it writes one tracking row to `jobops_request_queue` (`kind='new_job_route'`, `dedupe_key='new_job_route:<fp>'`) if no open one exists. It does not claim jobs, change jobs rows, or submit.
- Existing `new` rows (UKG, 4 Amazon) were not backfilled or re-fired.

Parallel path: JobOps separately added `jobs_25_new_job_webhook` -> `notify_jobops_new_job()`, which posts to the JobOps routine "New job intake + lane routing (webhook)" (`new-job-intake-lane-routing-webhook`) and logs to `job_intake_webhook_events`. Both triggers are enabled, so one new lead currently sends two webhooks. Neither was removed here.

Verified 2026-12-24 8:50 PM CT with temporary row `test-job-new-webhook-verify`: HTTP 200, `delivery='delivered'`, runUuid `fc09bf11-0584-4e5e-a45a-e5aff6fee976`. The test row and its event were deleted afterwards.

## JobOps new-job intake webhook (2026-12-24 8:55 PM CT)

Sai approved this path on 2026-12-24 ("Implement the missing new-job trigger + your webhook routine"). It wakes JobOps when a job becomes `status='new'` with no owner, so JobOps can claim it and route it to TsentaBot or ApplyEngine. Event-driven only; no poller.

| Trigger | Table | Timing | Function | Purpose |
|---|---|---|---|---|
| `jobs_25_new_job_webhook` | `jobs` | AFTER INSERT OR UPDATE OF status, owner | `notify_jobops_new_job` | Sends a signed webhook to the JobOps new-job intake routine when an unowned job is inserted as `new` or returns to unowned `new`. |

- Receiver: routine "New job intake + lane routing (webhook)" (`new-job-intake-lane-routing-webhook`), enabled, muted (`deliverTo: []`). URL `https://api2.cursor.sh/automations/webhook/1cf088f4-4c7f-59b3-86f3-5e895cd9b955`.
- Auth: header `X-JobOps-Signature: t=<unix_seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`. pg_net sends `convert_to(body::text, 'UTF8')`, so the signature covers `v_payload::text`.
- Signing secret: Supabase Vault name `jobops_new_job_webhook_secret`. Never print or commit the value. If it is missing, the function raises a warning, logs `skipped_missing_secret`, and lets the job write succeed.
- Fires only when `NEW.status = 'new'` and `NEW.owner IS NULL`, and either the row is inserted (`job_inserted_new`) or an update changed it into that state (`job_returned_new`: old status was not `new`, or old owner was not null).
- Skips notes starting with `backfill:` and notes containing `no_wake`.
- Payload: `source`, `event_type`, `op`, `fingerprint`, `job_id`, `company`, `title`, `ats`, `location`, `apply_url`, `status`, `owner`, `notes` (first 500 chars), `detected_at`, `posted_at`, `occurred_at`.
- Observability table `public.job_intake_webhook_events`: `id`, `event_type`, `fingerprint`, `company`, `title`, `ats`, `status`, `owner`, `net_request_id`, `http_status`, `created_at`, plus `delivery`, `error_msg`, `delivery_checked_at`. RLS on; revoked from anon and authenticated.
- `reconcile_job_intake_webhook_delivery()` copies pg_net results into that table. View `v_job_intake_webhook_delivery` joins `net._http_response` and shows `delivery_outcome`.
- Does not change `jobs_20_status_webhook` or `notify_attention_webhook`.
- Migration: `docs/sql/20261224_jobops_new_job_webhook.sql` (local copy `/workspace/h1b_system/docs/20261224_jobops_new_job_webhook.sql`).
- Verified 2026-12-24 8:51 PM CT with temporary row `smoke-test-new-job-webhook-20261224` (company Auger, so it is skipped and not routed). pg_net request 48 returned HTTP 200 with runUuid `56a5b17d-28b5-4128-9716-421c418b74b6`. The routine woke and set the row to `skipped` with note "JobOps: blacklisted company Auger; smoke test, not routed". The test row and its event were deleted afterwards. The existing 5 `new` rows (UKG and 4 Amazon) and the 280 parked backfill holds were not touched.
- Overlap: `jobs_25_new_lead_webhook` (section above) was added separately at about the same time and also fires on new unowned jobs, so one new lead currently sends two webhooks, to two routines. Neither trigger was removed. Which one stays is an open decision.

## Lane priority queues, lead_uuid tracing & wake trigger (2026-12-25)

Migration: `docs/sql/20261225_lane_priority_queues_and_lead_uuid.sql` (applied as `20261225_lane_priority_queues_and_lead_uuid`).

### Both new-job triggers kept
- `jobs_25_new_job_webhook` (`notify_jobops_new_job`) — JobOps routing webhook (includes `lead_uuid`).
- `jobs_25_new_lead_webhook` (`notify_new_job_webhook`) — SystemObserver observability webhook (includes `lead_uuid`).

### Tables & trigger
- `public.lane_priority_queue`: priority queue for `tsenta` and `applyengine` keyed by `lead_uuid` + `fingerprint`, partial unique index on active `(lane, fingerprint) WHERE status IN ('queued','claimed')`, ordering index `(lane, status, priority DESC, created_at ASC, id ASC)`, nullable `webhook_request_id`.
- `public.lane_webhook_endpoints`: per-lane webhook target config (`webhook_url`, `vault_secret_name`, `signature_header`, `auth_mode` `hmac|bearer`, `enabled`). Seeded with disabled placeholders for `tsenta` (`tsenta_queue_webhook_secret`) and `applyengine` (`applyengine_queue_webhook_secret`).
- Trigger `lane_priority_queue_10_wake_lane` (`AFTER INSERT ON public.lane_priority_queue FOR EACH ROW WHEN (NEW.status = 'queued')` -> `notify_lane_queue_webhook()`). Skips if `reason ILIKE '%no_wake%'`; cleanly no-ops if lane endpoint is disabled or secret missing; when enabled, sends `net.http_post` (`event_type: 'lane_job_queued'`) and stores `webhook_request_id`.

### Views, RPCs & CLI
- Views: `public.v_tsenta_priority_queue`, `public.v_applyengine_priority_queue`, `public.v_lead_trace` (stage timestamps + `detect_to_webhook_sec`, `webhook_to_queue_sec`, `queue_wait_sec`, `claim_to_apply_sec`, `detect_to_apply_min`, `post_to_apply_min`).
- RPCs: `enqueue_lane_job`, `claim_next_lane_job` (`FOR UPDATE SKIP LOCKED` + stale claim reclaim + claims unowned `new` row on `public.jobs`), `finish_lane_job`.
- CLI: `h1b_db.py lane-enqueue | lane-claim | lane-finish | lane-queue | lead-trace` (JSON mirrors in `/workspace/h1b_system/queue/{tsenta,applyengine}_priority_queue.json`).


## Resume-ready lane wake (2026-12-29, migration `2026_12_29_resume_ready_lane_wake`)

Sai authorized this on 2026-12-29 at 3:19 PM PT ("You can add it and update on git"). Event-driven only: no poller, cron, or daemon.

### Gap closed
Before: when Sai approved a held job, `attention_items` became `resume_state='ready_to_resume'` and `attention_items_40_resume_queue` queued a row in `attention_resume_queue`. The only webhook was `attention_items_webhook` -> `notify_attention_webhook`, which wakes SystemObserver's routine "Attention webhook resume" (`attention-webhook-resume`). That routine refreshes `user_blockers.json` and `attention_resume_queue.json` and does not wake any bot. TsentaBot and ApplyEngine claimed resumes (`h1b_db.py claim-resume --owner <lane>`) only at the start of their own runs, and those runs started when a new job landed in `lane_priority_queue`. An approved resume therefore waited for the next new job.

Now: a row entering `attention_resume_queue` with `state='queued'` sends a signed `resume_ready` webhook to the lane that owns it.

| Trigger | Table | Timing | Function | Purpose |
|---|---|---|---|---|
| `attention_resume_queue_20_wake_lane` | `attention_resume_queue` | AFTER INSERT OR UPDATE, WHEN `NEW.state='queued'` | `notify_resume_ready_lane_webhook` | POSTs `resume_ready` to the owning lane's existing webhook. |
| `attention_resume_queue_05_placeholder_guard` | `attention_resume_queue` | BEFORE INSERT OR UPDATE | `attention_resume_queue_placeholder_guard` | A row that would be `queued` while a `[Sai to add` placeholder remains becomes `removed` (`removed_reason='placeholder_[Sai to add'`). Also clears `woke_at` when a row leaves `queued`. |
| `attention_items_20_placeholder_guard` | `attention_items` | BEFORE INSERT OR UPDATE (after `attention_items_10_enforce_contract`) | `attention_items_placeholder_guard` | If the computed state is `ready_to_resume` but the item summary/question or a linked job's notes contain `[Sai to add`, keeps it `needs_sai=true`, `status='open'`, `resume_state='waiting_on_sai'`. Skips `backfill_parked`. |

- Fires on INSERT with `state='queued'`, and on UPDATE only when the state changes into `queued` (a released or re-approved row re-enters through `ON CONFLICT ... DO UPDATE`, so INSERT alone would miss it).
- Lane: `attention_resume_queue.lane` (copied from `jobs.owner`). `tsenta` goes to the TsentaBot routine `tsenta-priority-queue-webhook`, `https://api2.cursor.sh/automations/webhook/4ab74b29-e75d-5ad1-9fc2-9c061edd92f4`. `applyengine` goes to the ApplyEngine routine `applyengine-lane-priority-queue-webhook`, `https://api2.cursor.sh/automations/webhook/5acac69d-6d8d-5b93-902f-835aea739ee2`. Both come from `public.lane_webhook_endpoints`.
- Signing: same as `notify_lane_queue_webhook`. Header `X-Lane-Signature: t=<unix_seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`, secret from Vault by the endpoint's `vault_secret_name` (`tsenta_queue_webhook_secret` / `applyengine_queue_webhook_secret`). Never print or commit the values.
- Payload: `{event:'resume_ready', event_type:'resume_ready', attention_id, job_fingerprint, fingerprint, lane, lead_uuid, resume_queue_seq, job_status, occurred_at}`.
- Dedupe: at most one wake per queued episode. `woke_at` is stamped after a successful `net.http_post`; a later update that leaves the row `queued` does not wake again. When the row leaves `queued` (claimed, done, removed), `woke_at` is cleared, so a later genuine re-entry into `queued` (for example Sai answers again after a reopen) wakes the lane once more.
- New columns on `attention_resume_queue`: `woke_at`, `wake_request_id`, `wake_status`, `wake_count`.
- Every attempt is logged in `attention_webhook_events` (`source_table='attention_resume_queue'`, `event='resume_ready'`, `row_id=<attention_id>`, `new_status=<lane>`, `request_id`). Skip reasons: `skipped_unknown_lane`, `skipped_placeholder`, `skipped_endpoint_disabled`, `skipped_missing_secret`, `error`.
- Does not change `attention_items_webhook`, `notify_attention_webhook`, `lane_priority_queue_10_wake_lane`, or either new-job trigger. Does not claim jobs or submit applications.
- Placeholder rule for lanes: never resume or submit a job whose notes, or whose attention summary, contain `[Sai to add`. The database now keeps such items waiting on Sai. If a lane ever receives one, release it with `h1b_db.py release-resume --attention-id <id> --fingerprint <fp> --reopen-for-sai`.
- Lane routines: on any wake from their lane webhook, including `event='resume_ready'`, call `python3 /workspace/h1b_system/scripts/h1b_db.py claim-resume --owner <tsenta|applyengine> --limit 5`, finish each returned item with Sai's answer, and also run `lane-claim` for new jobs as before. The 2026-12-29 test showed both lanes already do this.
- SQL: `docs/sql/2026-12-29_resume_ready_lane_wake.sql`.

Verified 2026-12-29 3:24-3:27 PM PT with disposable `resumewaketest-*` rows:
- Direct queue inserts for `tsenta` and `applyengine`: pg_net 296 and 297, both HTTP 200.
- An update that left a row `queued` sent nothing. Moving it to `removed` and back to `queued` sent one new wake (pg_net 298, HTTP 200).
- Approval path, ApplyEngine lane: approving the test item queued it and woke ApplyEngine (pg_net 303, HTTP 200). ApplyEngine claimed it via `claim_attention_resume` about 2 seconds later and then marked the disposable job `skipped` ("not a real job... No application submitted").
- Approval path, Tsenta lane: woke TsentaBot (pg_net 309, HTTP 200). TsentaBot claimed it via `claim_attention_resume` about 7 seconds later.
- Placeholder guard: approving a test item whose job notes contained `[Sai to add:` left it `needs_sai=true`, `waiting_on_sai`, with no queue row and no wake.
- All test rows, events, outcomes, and lifecycle rows were deleted. The 280 `backfill_parked` attention rows and the 220 held `backfill:` jobs had identical hashes before and after. NetDocuments (`job-hold-170a57a34861a6e7`) stayed `waiting_on_sai`.
