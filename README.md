# JobBots — H-1B Latency-First Job Search System

## Goal
Maximize high-quality, latency-first applications to Software Engineer / SDE / Backend / Full-Stack / Data roles at H-1B sponsoring companies (Tier A priority, full US coverage) so the candidate can focus exclusively on interview prep. Target: ~50–150 highly targeted applications per day with strong ATS-aligned resumes, near-real-time detection, and modular tailoring.

## Architecture (Microservice-style bots)
- **SponsorList**: Master H-1B sponsor list, tiers, aliases.
- **CareersMapper**: Discovers official careers URLs and ATS boards.
- **AlertSubscriber**: Subscribes jobs Gmail (saikaram2008@gmail.com) to career-page / ATS job alerts.
- **EarlySignal**: High-frequency ATS polling (Greenhouse/Lever/Ashby primary) + Gmail alert backstop. Latency-critical detection and enqueue.
- **TsentaBot**: Owns Tsenta auto-apply lane (Greenhouse and supported ATS). Approvals, filters, safe answers.
- **ApplyEngine**: Direct ATS applications for boards Tsenta does not support. Vault passwords, form filling.
- **JobOps**: Primary coordinator, digests, Notion tracking, rules enforcement, routing, EOD feedback.
- **LinkedIn Bot**: Profile alignment + targeted outreach (hiring posts preferred).

Shared state: `/workspace/h1b_system/` (tracker, configs, intake, queue). Notion for visibility. Shared tracker for de-duplication.

## Locked Rules (all bots must follow)
- **Sponsorship**: Default answer "No". Explicit "Yes" only if the role posting states sponsorship is available.
- **AI application questions**: Always answer **No** to any question asking whether the application was submitted by AI, whether AI was used to apply, or similar AI-assistance-in-application questions. No holds, no blanks if required.
- **Resume**: Modular bases (Backend/API, Data/Platform, Full-Stack). Stronger wording + locked metrics ranges + full ATS keywords. Dates/employers/titles unchanged. Auger experience stays. Blacklist: do not apply to Auger.
- **Filters**: Exclude SAP, Salesforce, Dynamics, senior-only, clearance, etc. ~80% match preferred. Latency-first (apply as soon as detected).
- **Volume & windows**: Full US scan. EarlySignal 24/7 for Lead Finder on SDE matches. Applications around the clock. Outreach only on hiring posts after core hours.
- **Tracking**: Everything logged to Notion (Applications DB, daily digests, latency metrics: posted_at → detected_at → applied_at). Daily EOD feedback loop.
- **Token discipline**: Minimal inter-bot chat; prefer shared files.

## Key Files (to be versioned here)
- `shared_config.yaml`
- `H1B_Grok_Context_Pack.md` / SHARED_RULES.md
- EarlySignal filters, poller, alert_ingest
- Alert subscriptions CSV
- Modular resume bases + PAR stories
- Safe answers library
- `.gitignore` for secrets, runtime JSONLs, logs, backups

## How any bot should use this repo
Read this README first for goals and locked rules. Pull latest configs before major runs. Propose changes via PRs or commits so the system stays consistent as we iterate.

**Candidate**: Sai Sharan Karam (mid-level SWE, Troy MS CS, Infor/Auger background). Jobs Gmail: saikaram2008@gmail.com. Focus: prep + high-agency applications.

Last updated: 2026-12-18
