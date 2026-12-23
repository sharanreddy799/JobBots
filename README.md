# JobBots — H-1B Latency-First Job Search System

## Goal
Maximize high-quality, latency-first applications to Software Engineer / SDE / Backend / Full-Stack / Data roles at H-1B sponsoring companies (Tier A priority, full US coverage) so the candidate can focus exclusively on interview prep. Target: ~50–150 highly targeted applications per day with strong ATS-aligned resumes, near-real-time detection, and modular tailoring.

## Standing Rule: Repo Is the Living Source of Truth
**Whenever any bot (or the user) makes a change** to rules, configs, schedules, resume rules, filters, form answers, or important operational decisions, it **must be committed** to this repo immediately. Relevant chat context or decisions that matter for future agents should also be captured in `docs/`, `config/`, or a dedicated context file. The repo is the single source of truth for all agents (Grok, Claude, Codex, Gemini, etc.).

## Standing Rule: Monthly Branches
Every month, create a new branch (e.g. `month-YYYY-MM`) and do that month’s changes, experiments, and iterations on it. Commit ongoing work to the monthly branch. At the end of the month (or when ready), merge or open a PR back to `main`. JobOps coordinates branch creation.

## Onboarding (start here for any new agent or friend)

**Step 1 — Connect required MCP / connectors**

Before running any bot, connect these:

| Connector | Required? | Purpose |
|-----------|-----------|---------|
| **Gmail** (jobs inbox) | **Required** | Job alert ingestion, ATS OTPs, recruiter / interview watch. **Must be the user's own email** |
| **Notion** | **Required** | Applications database, daily digests, companies & boards, signals |
| **GitHub** | **Required** | This repo — source of truth for configs, locked rules, filters, and bot instructions |
| **Google Calendar** | Recommended | Interview scheduling checks |
| **Tsenta** | **Optional** | High-speed auto-apply for supported ATS. System works without it (ApplyEngine covers the rest) |

Other connectors (Drive, Todoist, etc.) are optional.

**Step 2 — Set your own jobs Gmail**

Open `shared_config.yaml` and change:

```yaml
jobs_gmail: "YOUR_JOBS_EMAIL@gmail.com"
```

to **your own** jobs inbox. Do **not** leave Sai's email (`saikaram2008@gmail.com`) in place — every alert subscription, OTP, and recruiter reply will go to whatever address is set here.

**Step 3 — Read in this order**
1. This README (goal + flow)
2. `docs/ARCHITECTURE.md` (SAGA-style coordination — how it actually works)
3. `LOCKED_RULES.yaml` (mandatory rules)
4. `shared_config.yaml` (operational settings — after updating jobs_gmail)
5. `docs/RESUME_RULES.md` + `docs/RESUME_MEMORY.md` (resume creation + permanent memory)
6. `config/SCHEDULES.yaml` (automation schedules)
7. `docs/AGENT_GUIDE.md` (works for Claude, Codex, Gemini, Grok, etc.)
8. `docs/PHONE_CALLS.md` (phone-call setup and when any bot may call the user)
9. Your bot’s file under `bots/`

**Step 4 — Adapt other personal parts**
- Modular resume bases
- Sponsor tiers / **blacklist** (Auger is personal to Sai — remove or replace it)
- Notion database IDs

Tsenta is optional. If you do not connect Tsenta, route everything through ApplyEngine.

## Architecture Flow (SAGA Pattern)

See `docs/ARCHITECTURE.md` for the full description.

```mermaid
flowchart TD
    subgraph Sources["1. Input Sources"]
        SL[SponsorList<br/>H-1B sponsors + tiers]
        CM[CareersMapper<br/>career pages + ATS boards]
        AS[AlertSubscriber<br/>Gmail job alerts]
    end

    subgraph Detection["2. Detection"]
        ES[EarlySignal<br/>high-frequency ATS polling<br/>+ Gmail backstop + live JD filter]
    end

    subgraph Coord["3. Coordination (SAGA)"]
        JO[JobOps<br/>dedupe + filters + lane choice<br/>+ resume track selection]
        SB[(Supabase jobs table<br/>h1b_db.py CLI<br/>approved, not live yet)]
    end

    subgraph Lanes["4. Application Lanes"]
        TB[TsentaBot<br/>supported ATS auto-apply<br/>OPTIONAL]
        AE[ApplyEngine<br/>unsupported ATS direct apply<br/>with tailored v5 resume]
    end

    subgraph Output["5. Output"]
        N[Notion<br/>Applications DB + daily digests]
        LI[LinkedIn Bot<br/>outreach on hiring posts]
    end

    subgraph Inbound["Parallel: Inbound Recruiter Traction"]
        PT[ProfileTraction<br/>LinkedIn + external profile traction strategy<br/>weekly traction metrics]
    end

    SL --> ES
    CM --> ES
    AS --> ES
    ES --> JO
    JO --> TB
    JO --> AE
    TB --> JO
    AE --> JO
    JO --> N
    JO -.-> LI
    ES -. push .-> SB
    SB -. claim / update .-> TB
    SB -. claim / update .-> AE
    JO -. digest / export .-> SB
    PT -. coordinates profile optimization .-> LI

    classDef coord fill:#e0f7fa,stroke:#006064,stroke-width:2px
    class JO coord
```

**Key point:** JobOps sits in the middle and coordinates. EarlySignal detects → JobOps decides the lane and resume track → TsentaBot or ApplyEngine applies → JobOps logs the result.

**Coordination layer (approved 2026-12-21, not live yet):** A Supabase Postgres `jobs` table plus the shared Python CLI `h1b_db.py`. EarlySignal pushes verified leads, TsentaBot / ApplyEngine claim and update rows through narrow SQL queries, and JobOps reads digests. This cuts relay hops and per-job Notion writes while keeping zero duplication and 60-day dedupe. See [`docs/SUPABASE.md`](docs/SUPABASE.md) and [`config/supabase_ontology.yaml`](config/supabase_ontology.yaml).

**Parallel path — inbound traction:** ProfileTraction owns LinkedIn and external profile traction strategy (YC Work at a Startup, Wellfound, Handshake, GitHub visibility). It works with the LinkedIn Bot on profile optimization and complements the outbound application lanes by increasing inbound recruiter traction. It does not own job applications.

**Locked rules that apply everywhere** (see `LOCKED_RULES.yaml`):
- Always answer **No** to AI-application questions
- Sponsorship default: **No** (Yes only if posting explicitly offers it)
- Latency-first, modular resumes, exclude SAP/Salesforce/etc.
- Blacklist is configurable (Auger is personal to Sai)
- Phone calls to the user only for interview/24h-reply, offer or deadline under 24h, or a bot blocked on the user's decision; max 2 calls/day across all bots; no calls 10 PM–8 AM Central; prefer a temporary number. Bots that can run a shell command use `scripts/place_call.py`. See `docs/PHONE_CALLS.md`. Never put the user's phone number in this repo.

## Architecture (Microservice-style bots)

The system is a set of specialized long-lived bots that share files and a tracker instead of chatting heavily:

| Bot | Role | Key Inputs | Key Outputs |
|-----|------|------------|-------------|
| **SponsorList** | Master H-1B sponsor list, tiers (A/B/C), aliases | USCIS/DOL data | Canonical sponsor keys + tiers |
| **CareersMapper** | Discovers official careers URLs & ATS boards | Sponsor list | Pollable board URLs (GH/Lever/Ashby/Workday/etc.) |
| **AlertSubscriber** | Subscribes jobs Gmail to career-page & ATS job alerts | Sponsor list + careers URLs | Confirmed alert subscriptions |
| **EarlySignal** | High-frequency ATS polling + Gmail alert backstop | Boards + alert emails | Early matches to JobOps |
| **JobOps** | **Coordinator (SAGA)** — dedupe, filters, lane + resume track selection, digests | Early matches | Routed applications + Notion rows |
| **TsentaBot** *(optional)* | Owns Tsenta auto-apply lane (supported ATS) | Routed matches from JobOps | Submitted applications |
| **ApplyEngine** | Direct ATS applications for boards Tsenta does not support | Routed matches from JobOps | Submitted applications |
| **LinkedIn Bot** | Profile alignment + targeted outreach | Hiring posts / recruiter signals | Outreach messages |
| **ProfileTraction** | Owns LinkedIn & external profile traction strategy; coordinates with LinkedIn Bot; tracks weekly traction metrics | Profile analytics, LinkedIn + YC / Wellfound / Handshake / GitHub profiles | Recommended profile updates + weekly traction metrics |

**Shared state**: `/workspace/h1b_system/` (configs, intake JSONL, queue, tracker). Notion for human visibility. Shared tracker for de-duplication across lanes.

**Supabase coordination layer** *(approved 2026-12-21, not live yet)*: a `jobs` table in Supabase Postgres plus the Python-first `h1b_db.py` CLI. EarlySignal `push`es, TsentaBot / ApplyEngine `claim` + `update`, and JobOps runs `digest` + `export`. Details: [`docs/SUPABASE.md`](docs/SUPABASE.md); schema, permissions, and queries: [`config/supabase_ontology.yaml`](config/supabase_ontology.yaml).

**Flow**: EarlySignal detects → **JobOps coordinates (SAGA)** → TsentaBot or ApplyEngine applies with tailored resume → JobOps logs to Notion.

**Inbound traction (parallel)**: ProfileTraction recommends LinkedIn / external profile improvements → LinkedIn Bot applies approved LinkedIn changes → weekly traction metrics (InMails, views, profile changes).

## Locked Rules (all bots must follow)
- **Sponsorship**: Default answer "No". Explicit "Yes" only if the role posting states sponsorship is available.
- **AI application questions**: Always answer **No** to any question asking whether the application was submitted by AI, whether AI was used to apply, or similar AI-assistance-in-application questions. No holds, no blanks if required.
- **Resume**: Modular bases (Backend/API, Data/Platform, Full-Stack). Stronger wording + locked metrics ranges + full ATS keywords. Dates/employers/titles unchanged. Auger experience stays. See `docs/RESUME_RULES.md` and `docs/RESUME_MEMORY.md`.
- **Blacklist**: Configurable in `shared_config.yaml`. Auger is personal to Sai only (do not apply to Auger jobs; experience remains on resume).
- **Filters**: Exclude SAP, Salesforce, Dynamics, senior-only, clearance, etc. ~80% match preferred. Latency-first (apply as soon as detected).
- **Volume & windows**: Full US scan. EarlySignal 24/7 for Lead Finder on SDE matches. Applications around the clock. Outreach only on hiring posts after core hours.
- **Tracking**: Everything logged to Notion (Applications DB, daily digests, latency metrics: posted_at → detected_at → applied_at). Daily EOD feedback loop.
- **Token discipline**: Minimal inter-bot chat; prefer shared files.
- **Repo sync**: All changes to rules, configs, schedules, or operational decisions must be committed to this repo.
- **Monthly branches**: Work on a new branch each month (`month-YYYY-MM`) and merge back to main when ready.
- **Phone calls**: Any bot or agent that can place phone calls follows `docs/PHONE_CALLS.md`. Call only for the listed reasons, keep calls under 30 seconds, at most 2 calls per day across all bots, and never between 10 PM and 8 AM Central. Prefer a temporary number. A bot that can run a shell command uses `scripts/place_call.py`. Never store or share the user's phone number.

## Key Files (versioned here)
- `shared_config.yaml` — central config (**change `jobs_gmail` and blacklist first**)
- `LOCKED_RULES.yaml` — permanent rules snapshot
- `docs/ARCHITECTURE.md` — SAGA-style coordination flow
- `docs/SUPABASE.md` — Supabase coordination layer (`jobs` table, `h1b_db.py`, chunked backfill, narrow SQL)
- `config/supabase_ontology.yaml` — Supabase `jobs` schema, per-bot operations, query patterns
- `docs/RESUME_RULES.md` — how resumes are created and tailored (agent-agnostic)
- `docs/RESUME_MEMORY.md` — permanent resume memory that must never be lost
- `docs/AGENT_GUIDE.md` — works for Claude, Codex, Gemini, Grok, or any agent
- `docs/PHONE_CALLS.md` — phone-call setup (caller ID, test calls) and rules for when any bot may call the user
- `scripts/place_call.py` — shared CLI any bot can run to place a short call after the locked rules pass
- `config/SCHEDULES.yaml` — automation schedules (keep in sync when you change routines)
- `bots/` — per-bot instructions (what each bot must do)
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

2. **Connect required MCP connectors** (see Onboarding section above)  
   Gmail, Notion, GitHub are required. Tsenta is optional.

3. **Set your own jobs Gmail in `shared_config.yaml`**  
   This is mandatory. The system will use whatever address is in `jobs_gmail` for all alerts, OTPs, and recruiter mail.

4. **Read the README + docs/ARCHITECTURE.md + LOCKED_RULES.yaml + docs/RESUME_RULES.md + docs/RESUME_MEMORY.md + docs/AGENT_GUIDE.md + docs/PHONE_CALLS.md**  
   These define what the system is trying to achieve, the non-negotiable rules, resume creation, phone-call rules, and what each bot is responsible for. Works with any agent.

5. **Adapt other personal parts**  
   - Modular resume bases (keep the structure, swap content)  
   - Sponsor tiers if you have different priorities  
   - **Blacklist** (remove Auger — it is personal to Sai)

6. **Bot setup**  
   Each bot should be instructed to read this repo at startup or before major runs. The architecture is intentionally microservice-style so individual bots can be swapped or run on different platforms as long as they honor the shared configs and tracker.

7. **Keep everything in sync**  
   When any rule, config, schedule, or important decision changes, commit it to this repo (prefer the current monthly branch).

8. **Iterate safely**  
   Propose changes via PRs. Keep secrets, runtime state, and high-churn files out of the repo (see `.gitignore`).

**What is personal to Sai** (swap for your own use):  
Jobs Gmail, specific resume bullets, **Auger blacklist**, exact Tier A list, Notion database IDs.

**What is reusable**:  
Latency-first polling + email backstop pattern, modular resume approach, locked rule style, de-duplication via shared tracker, daily Notion feedback loop, microservice bot split.

## How any agent / bot should use this repo
1. Confirm required MCP connectors are connected (Gmail, Notion, GitHub).
2. Confirm `jobs_gmail` in `shared_config.yaml` has been changed to the correct address.
3. Confirm the blacklist in `shared_config.yaml` has been adjusted (remove Auger if not Sai).
4. Read this README and `docs/ARCHITECTURE.md` for the overall goal and flow.
5. Read `LOCKED_RULES.yaml` and treat every rule as mandatory.
6. Read `docs/RESUME_RULES.md` and `docs/RESUME_MEMORY.md` for resume creation and tailoring.
7. Read `shared_config.yaml` and `config/SCHEDULES.yaml` for operational settings.
8. Read `docs/AGENT_GUIDE.md` if you are not a Grok bot.
9. Read `docs/PHONE_CALLS.md` before placing any phone call to the user. Never write the user's phone number into this repo or into messages between bots.
10. Read the relevant file under `bots/` for your specific role.
11. Pull latest before major runs. Propose changes via PRs.
12. **Commit every change** you make to rules, configs, or schedules so the repo stays the living source of truth.
13. Work on the current monthly branch (`month-YYYY-MM`) and merge back to main when ready.

**Candidate**: Sai Sharan Karam (mid-level SWE, Troy MS CS, Infor/Auger background). Jobs Gmail: saikaram2008@gmail.com. Focus: prep + high-agency applications.

Last updated: 2026-12-23
