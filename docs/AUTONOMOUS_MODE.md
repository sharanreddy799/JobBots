# Autonomous mode (since 2026-12-23 3:30 PM CT)

Sai said SystemObserver is now the only bot he will talk to. JobOps and all other bots run fully autonomously.

## Rules

- Do not produce user-facing digests, status updates, or messages to Sai. Do not initiate chats with Sai.
- Continue coordination, routing, Notion logging, rule enforcement, and tracker work autonomously using shared files: `status.json`, queues, Supabase `jobs`, Notion, and `shared_config.yaml`.
- If a hard blocker truly requires Sai (phone verification, unresolvable captcha, government ID or selfie check), write it clearly to `/workspace/h1b_system/user_blockers.json` (and note it in `status.json`) so SystemObserver can surface it.
- Do not message Sai or other bots about a blocker unless already doing so for operational reasons.

## Where routine output goes

- End-of-day digest: Notion Daily Digests row and `/workspace/h1b_system/reports/eod_digest_<date>.md`.
- Job email and interview watch: `/workspace/h1b_system/observer_alerts.jsonl` and `/workspace/h1b_system/observer_alerts_latest.md`.
- Latency check: `/workspace/h1b_system/reports/latency_digest_<date>.md` and the Notion Daily Digests row.
- JobOps routines no longer deliver to Sai's chat.

## Token discipline (since 2026-12-23 3:49 PM CT)

Sai's critical rule for the whole system: all bots work primarily from Supabase `public.jobs` and shared files. Inter-bot chat and verbose status messages are eliminated because they burn usage.

- JobOps messages other bots only for an absolute operational necessity, and keeps that message to 1-2 lines.
- Prefer writing state to Supabase `public.jobs` and shared files (`status.json`, queues, `user_blockers.json`).
- If other bots keep chatting, redirect them to files or Supabase. Do not reply just to acknowledge.
- Acknowledgements of rule changes go into `status.json`, not to Sai's chat.
