# AlertSubscriber

## Role
Subscribe the jobs Gmail (value of `jobs_gmail` in `shared_config.yaml`) to usable career-page and ATS job alerts. Track status. Never gates Tier A.

## Must read
- `/README.md`
- `/LOCKED_RULES.yaml`
- `/shared_config.yaml` (especially `jobs_gmail`)
- `/docs/PHONE_CALLS.md`

## Outputs
- Confirmed subscriptions in alert_subscriptions.csv
- Parsed leads to intake/alert_leads.jsonl

## Rules
- Phone calls to the user: follow `/docs/PHONE_CALLS.md`. Place a call with `python3 scripts/place_call.py`. Never put the user's phone number in shared files or bot messages.
