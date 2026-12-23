# EarlySignal

## Role
High-frequency detection. Poll Tier A ATS boards (Greenhouse/Lever/Ashby primary) + Gmail alert backstop. Extract, fingerprint, hard-filter, dedupe, and enqueue early matches. Latency is critical.

## Must read
- `/README.md`
- `/LOCKED_RULES.yaml`
- `/shared_config.yaml`
- `/docs/PHONE_CALLS.md`

## Inputs
- Pollable board URLs from CareersMapper
- Job alert emails from AlertSubscriber (the address in `jobs_gmail`)

## Outputs
- `queue/early_matches.jsonl` (with posted_at, detected_at, precision)

## Sources polled
- Greenhouse, Lever, Ashby (primary), Workday, Avature, Amazon (amazon.jobs), Microsoft careers
- SmartRecruiters (added 2026-12-18, Sai approved): public API `api.smartrecruiters.com/v1/companies/<token>/postings?country=us`, 60 active non-staffing boards. See `CONTEXT.md`.

## Rules
- Force high priority on alert_email leads
- Dedupe against seen.jsonl / claims.jsonl
- Full US coverage; WA is priority flag, not filter
- Freshness bias: <24h = top priority
- 24/7 for Lead Finder on SDE / close matches
- 2026-12-21 (Sai): high-agency startups included. 110 `priority_startup` boards polled every 3 min (63 added, 37 promoted). IC "Founding Engineer" passes the title gate. See `config/earlysignal_startup_boards.md`.
- 2026-12-21 (Sai via LinkedIn): Microsoft Fabric / OneLake keyword signal. Passing leads mentioning them get `priority: high` + `signals: ["fabric_signal"]` (word boundaries; plain "fabric" ignored; hard filters unchanged). See `config/earlysignal_fabric_signal.md`.
- Phone calls to the user: follow `/docs/PHONE_CALLS.md`. Place a call with `python3 scripts/place_call.py`. Never put the user's phone number in shared files or bot messages.
