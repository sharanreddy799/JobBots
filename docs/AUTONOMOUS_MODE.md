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
