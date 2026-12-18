# JobBots — H-1B Latency-First Job Search System

## Goal
Maximize high-quality, latency-first applications to Software Engineer / SDE / Backend / Full-Stack / Data roles at H-1B sponsoring companies (Tier A priority, full US coverage) so the candidate can focus exclusively on interview prep. Target: ~50–150 highly targeted applications per day with strong ATS-aligned resumes, near-real-time detection, and modular tailoring.

## Architecture Flow

![JobBots Latency-First Application Flow](https://github.com/sharanreddy799/JobBots/raw/main/docs/flow-diagram.png)

*(Diagram also available in the `docs/` folder once uploaded.)*

## Architecture (Microservice-style bots)

The system is a set of specialized long-lived bots that share files and a tracker instead of chatting heavily:

| Bot | Role | Key Inputs | Key Outputs |
|-----|------|------------|-------------|
| **SponsorList** | Master H-1B sponsor list, tiers (A/B/C), aliases | USCIS/DOL data | Canonical sponsor keys + tiers |
| **CareersMapper** | Discovers official careers URLs & ATS boards | Sponsor list | Pollable board URLs (GH/Lever/Ashby/Workday/etc.) |
| **AlertSubscriber** | Subscribes jobs Gmail to career-page & ATS job alerts | Sponsor list + careers URLs | Confirmed alert subscriptions |
| **EarlySignal** | High-frequency ATS polling + Gmail alert backstop | Boards + alert emails | Early matches queue (latency-critical) |
| **TsentaBot** | Owns Tsenta auto-apply lane (supported ATS) | Early matches | Submitted applications |
| **ApplyEngine** | Direct ATS applications for boards Tsenta does not support | Early matches | Submitted applications |
| **JobOps** | Coordinator, digests, Notion sync, rules enforcement, routing | All signals | Daily digests, priority alerts, Notion rows |
| **LinkedIn Bot** | Profile alignment + targeted outreach | Hiring posts / recruiter signals | Outreach messages |

**Shared state**: `/workspace/h1b_system/` (configs, intake JSONL, queue, tracker). Notion for human visibility. Shared tracker for de-duplication across lanes.

**Flow**: SponsorList → CareersMapper → (EarlySignal polling + AlertSubscriber emails) → EarlySignal enqueue → TsentaBot / ApplyEngine apply → JobOps logs to Notion + daily feedback loop.

## Locked Rules (all bots must follow)
- **Sponsorship**: Default answer "No". Explicit "Yes" only if the role posting states sponsorship is available.
- **AI application questions**: Always answer **No** to any question asking whether the application was submitted by AI, whether AI was used to apply, or similar AI-assistance-in-application questions. No holds, no blanks if required.
- **Resume**: Modular bases (Backend/API, Data/Platform, Full-Stack). Stronger wording + locked metrics ranges + full ATS keywords. Dates/employers/titles unchanged. Auger experience stays. Blacklist: do not apply to Auger.
- **Filters**: Exclude SAP, Salesforce, Dynamics, senior-only, clearance, etc. ~80% match preferred. Latency-first (apply as soon as detected).
- **Volume & windows**: Full US scan. EarlySignal 24/7 for Lead Finder on SDE matches. Applications around the clock. Outreach only on hiring posts after core hours.
- **Tracking**: Everything logged to Notion (Applications DB, daily digests, latency metrics: posted_at → detected_at → applied_at). Daily EOD feedback loop.
- **Token discipline**: Minimal inter-bot chat; prefer shared files.

## Key Files (versioned here)
- `shared_config.yaml` — central config
- `LOCKED_RULES.yaml` — permanent rules snapshot
- `H1B_Grok_Context_Pack.md` / SHARED_RULES.md
- EarlySignal filters, poller, alert_ingest
- Alert subscriptions CSV
- Modular resume bases + PAR stories
- Safe answers library
- `.gitignore` (excludes secrets, runtime JSONLs, logs, backups)

## How to reuse / share with friends

This repo is the **single source of truth** for goals, architecture, and locked rules. Friends (or future bots) can reuse it as follows:

1. **Clone the repo**  
   `git clone https://github.com/sharanreddy799/JobBots.git`

2. **Read the README + LOCKED_RULES.yaml first**  
   These define what the system is trying to achieve and the non-negotiable rules.

3. **Adapt the personal parts**  
   - Jobs Gmail address  
   - Modular resume bases (keep the structure, swap content)  
   - Sponsor tiers if you have different priorities  
   - Blacklist / exclude filters

4. **Bot setup**  
   Each bot (EarlySignal, TsentaBot, ApplyEngine, JobOps, etc.) should be instructed to read this repo at startup or before major runs. The architecture is intentionally microservice-style so individual bots can be swapped or run on different platforms as long as they honor the shared configs and tracker.

5. **Iterate safely**  
   Propose changes via PRs. Keep secrets, runtime state, and high-churn files out of the repo (see `.gitignore`).

**What is personal to Sai** (swap for your own use):  
Jobs Gmail = `saikaram2008@gmail.com`, specific resume bullets, Auger blacklist, exact Tier A list, Notion database IDs.

**What is reusable**:  
Latency-first polling + email backstop pattern, modular resume approach, locked rule style, de-duplication via shared tracker, daily Notion feedback loop, microservice bot split.

## How any bot should use this repo
Read this README first for goals and locked rules. Pull latest configs before major runs. Propose changes via PRs or commits so the system stays consistent as we iterate.

**Candidate**: Sai Sharan Karam (mid-level SWE, Troy MS CS, Infor/Auger background). Jobs Gmail: saikaram2008@gmail.com. Focus: prep + high-agency applications.

Last updated: 2026-12-18
