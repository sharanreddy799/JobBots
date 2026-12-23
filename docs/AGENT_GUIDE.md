# Agent Guide (Claude, Codex, Gemini, Grok, etc.)

This system is agent-agnostic. Any capable agent can operate it by following these steps.

## Required Setup
1. Connect MCP connectors: Gmail (jobs inbox), Notion, GitHub. Tsenta is optional.
2. Clone this repo and set `jobs_gmail` in `shared_config.yaml` to **your own** address.
3. Read in order:
   - README.md
   - LOCKED_RULES.yaml
   - shared_config.yaml
   - docs/RESUME_RULES.md
   - docs/PHONE_CALLS.md
   - config/SCHEDULES.yaml
   - bots/<YourRole>.md

## Phone calls
Any agent that can place phone calls must follow `docs/PHONE_CALLS.md` and the `phone_calls` block in `LOCKED_RULES.yaml`. Call the user only for the listed reasons. Prefer a temporary number for calls to the user. A bot that can run a shell command places calls with `python3 scripts/place_call.py --bot <BotName> --reason <allowed-reason> --message "<short message>"`. Use `--dry-run` to check the rules without dialing. If the tool returns `no_answer`, message the user in chat. Never write the user's phone number into this repo, PRs, shared files, or messages between bots. The destination number comes only from `USER_PHONE_NUMBER`.

## Resume Workflow
Follow `docs/RESUME_RULES.md` exactly. Use modular bases. Always answer No to AI-application questions.

## Automations
Schedules live in `config/SCHEDULES.yaml`. When you change a schedule in any automation system, update that file and commit so the repo stays the source of truth.

## Core Loop
EarlySignal (or equivalent) detects → queue → Tsenta (optional) or ApplyEngine applies → JobOps logs to Notion + daily feedback.
