# Operational Context & Decision Log

Living log of durable rules, architectural decisions, and chat context for current and future agents. Keep this file updated and committed whenever an important operational decision is made.

## 2026-12-18 — Auger Blacklist Scope Clarification
- The Auger company blacklist is **personal to Sai only**, not a universal rule, and is configurable in `shared_config.yaml`. Others reusing `JobBots` should remove or replace it.
- Auger work experience remains on Sai's resumes.

## 2026-12-18 — Mandatory GitHub Source-of-Truth Rule (LOCKED)
- **Rule:** Whenever any bot (or Sai) changes rules, configs, schedules, resume rules, filters, or important operational decisions, commit the change to `sharanreddy799/JobBots` immediately.
- **Context capture:** Durable rules and chat context that matter for future agents or iterations belong in `docs/`, `config/`, or this `CONTEXT.md`.
- **Scope:** Enforced across JobOps, EarlySignal, TsentaBot, ApplyEngine, AlertSubscriber, and LinkedIn.

## 2026-12-18 — AI Application Questions (LOCKED)
- On any application form (Tsenta, ApplyEngine, or otherwise), always answer **No** if asked whether the application was submitted/applied by AI or whether AI was used to apply. No holds, no AI-use disclosures.

## 2026-12-18 — Live Architecture Notes
- **EarlySignal:** Runs `poller.py --daemon` continuously on the shared machine (1,931 boards), plus a 5-min queue/poller watch (7:00 AM–5:55 PM PT) and evening hiring-post search (5:15, 7:15, 9:15 PM PT).
- **TsentaBot:** Primary lane for all Tsenta-supported ATS (including Greenhouse, Lever, Ashby, Workday, Oracle, iCIMS, etc.) + hourly 24/7 approval/apply loop.
- **ApplyEngine:** Push-driven fallback lane for ATS boards Tsenta cannot support.
- **AlertSubscriber:** Real-time Gmail intake listener + daily 9:00 AM PT subscription growth.
- **LinkedIn:** Hourly weekday inbox check active; hiring-post search and outreach routines currently paused.
- **SponsorList & CareersMapper:** On-demand / woken by JobOps's weekly Monday 8:00 AM PT coverage-expansion routine.
- **Legacy bots (paused):** JobLine, JOB LEADS FINDER, MeeBoss.
