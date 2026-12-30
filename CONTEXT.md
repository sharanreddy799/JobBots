# Operational Context & Decision Log

Living log of durable rules, architectural decisions, and chat context for current and future agents. Keep this file updated and committed whenever an important operational decision is made.

## 2026-12-23 — Shared CLI calling tool for bots without a built-in phone tool
- **Ask:** Create a tool-call CLI using open-source calling mechanisms so any job-search bot can place a short phone call to the user, including scheduled routine runs that have no built-in phone-call tool.
- **Change:** Added `scripts/place_call.py`. A bot passes `--bot`, `--reason`, and `--message`. The tool enforces allowed reasons, the 30-second message budget, the shared 2-call America/Chicago daily cap, and quiet hours (10 PM–8 AM America/Chicago) before dialing. `--dry-run` checks rules without dialing. If the call is not answered, the tool exits with `no_answer` so the bot messages the user in chat.
- **Stack:** Asterisk ARI originates the SIP call; espeak-ng speaks the message locally. Reaching a mobile phone still needs a SIP trunk or telephony provider account, which is not open source and may cost money.
- **Secrets:** Destination number and SIP/ARI credentials come only from environment variables (`USER_PHONE_NUMBER`, `ASTERISK_ARI_URL`, `ASTERISK_ARI_USERNAME`, `ASTERISK_ARI_PASSWORD`, `SIP_TRUNK_ENDPOINT`). Never hardcode, commit, or log a phone number.
- **Details:** `docs/PHONE_CALLS.md`. Example Asterisk snippets: `config/asterisk/`. Tests: `tests/test_place_call.py`.

## 2026-12-23 — Phone calls to the user (setup + call rules)
- **Ask:** Document how a Grok Bot agent sets up phone calls to the user, and the rules for when any bot may call. Same rules for every bot or agent that can place calls. Do not put the user's phone number in the repo, PRs, or bot-to-bot messages.
- **Setup (2026-12-23):** Check for a saved caller ID. Verify the user's own mobile as caller ID only when the user asks directly (code texted to the user's verified mobile number; user replies with the code in chat). Tell the user once what caller ID does (shown to people called, callbacks reach their phone, used only for these calls, removable anytime, lasts 45 days). Place a short test call. Show any phone-call terms or approval cards in chat for the user to accept.
- **Observed test result:** A test call from the user's own verified number reached a "Please enter your password, then press pound" prompt and the phone never rang. A retry from a temporary number rang; the user answered and confirmed they heard the message. Prefer a temporary number for calls to the user unless the own-number path is later shown to ring.
- **Unattended routine test:** The one-time scheduled routine ran at 1:51 PM Central on 2026-12-23. It did not place a call because the scheduled routine run has no phone-call tool. The one-time test routine was then deleted. Scheduled routine runs cannot place phone calls, so calls to the user can only be placed from an interactive chat session. Calls to the user should prefer a temporary number because a call from the user's own verified number hit a password prompt and did not ring.
- **When a bot may call:** recruiter or employer asks for an interview or a reply within 24 hours; the user gets an offer or a deadline is less than 24 hours away; the bot is blocked and needs the user's decision.
- **Call rules:** under 30 seconds (what happened and what is needed); no more than 2 calls per day across all bots combined; no calls between 10 PM and 8 AM Central; if the user does not answer, message them in chat; never put the phone number in the repo, PRs, shared files, or messages between bots; use the verified number already saved for calls.
- **Details:** `docs/PHONE_CALLS.md`. Locked in `LOCKED_RULES.yaml` (`phone_calls`). Settings in `shared_config.yaml` (`phone_calls`).

## 2026-12-21 — EarlySignal: Microsoft Fabric / OneLake high-priority keyword signal (Sai via LinkedIn)
- **Ask:** track Microsoft Fabric / OneLake engineering openings across H-1B sponsor companies.
- **Change:** `filters.yaml` block `high_priority_keyword_signals` (patterns `microsoft fabric`, `ms fabric`, `onelake`/`one lake`/`one-lake`, case-insensitive, word boundaries). `poller.py` and `alert_ingest.py` boost an already-passing lead to `priority: high` and tag `signals: ["fabric_signal"]`. Plain "fabric" (clothing, Azure Service Fabric) does not match. Hard filters unchanged; no schedule change.
- **Coverage:** all 36 sponsors from the LinkedIn Fabric scan are already polled; Microsoft via bespoke board; UiPath and Sazabi already polled. No verified supported board for LSEG (Workday, HTTP 429 at check), Milliman (UKG), Lumen (Eightfold), IFS (HTTP 429), Osmos (nonsponsor, page did not load). No boards added or re-tiered.
- **Details:** `config/earlysignal_fabric_signal.md`.

## 2026-12-21 1:15 PM PT — EarlySignal: high-agency startup coverage (Sai [pt155u])
- **Ask:** Sai: "Common do try startups as well which want high agency".
- **Before:** 1,992 loaded boards. Only 10 were tier `priority_startup` (3-min fast group). Many startup boards sat in `rest` (20–60 min), `C` (20 min) or `us_software` (60 min). The title gate dropped bare "Founding Engineer" (`title_not_se_ic`).
- **Change (runtime, shared machine):** added **63 new startup boards** (Ashby 50, Greenhouse 12, Lever 1), each verified live (HTTP 200 + live jobs), and promoted **37 existing startup boards** (from rest/C/us_software) to `priority_startup`. `priority_startup` is now **110 boards** (Ashby 86, Greenhouse 23, Lever 1), polled every 3 min with Tier A. Loaded boards: 1,992 → 2,055.
- **Title gate:** `earlysignal/filters.yaml` `title_phrases` += `founding engineer` (IC only; Staff/Manager/Intern/mobile rejects and FDE exclusion unchanged).
- **Excluded:** Anduril, Palantir, Shield AI, Skydio (defense), Auger, SipX, Slight Edge AI, RapidCrew, Salesforce, Coinbase, Chainguard; `nonsponsor` boards not promoted. Dropped `ashby/magic` (Loyalist, not Magic AI).
- **Board list:** `config/earlysignal_startup_boards.md`.
- **Activation:** the daemon reloads the board list and filters.yaml every cycle; it picked up all 100 boards at 1:22 PM PT (PID 756333, no restart). First pass enqueued Resend Data Engineer and Meow Software Engineer x2 (Meow JDs require US citizenship/PR, no sponsorship).
- **Backups:** `*.bak-20261221-startups`.

## 2026-12-18 6:10 PM PT — Monthly Branch Workflow (Sai standing rule)
- **Rule:** Every month, create a new branch named `month-YYYY-MM` from `main` in `sharanreddy799/JobBots`, starting with `month-2026-12`. Commit all ongoing changes, rule/config/schedule updates, experiments, and iterations for that month to that month's branch, **not directly to `main`**.
- **Merge back:** At month end or when ready, merge or open a PR from `month-YYYY-MM` back to `main`.
- **Current branch:** `month-2026-12`, cut from `main` at `dc420cb` on 2026-12-18.
- **Scope:** JobOps, EarlySignal, TsentaBot, ApplyEngine, AlertSubscriber, and LinkedIn. This extends the locked GitHub source-of-truth rule: commits still go to `sharanreddy799/JobBots`, but onto the current monthly branch.
- **Recorded in:** `LOCKED_RULES.yaml` and `shared_config.yaml` (`monthly_branch_workflow`); runtime `shared_config.yaml` and `job-tracker/SHARED_RULES.md` on the shared machine.

## 2026-12-18 6:03 PM PT — Four Filter Relaxations (Sai approved)
- **1. Years cap <=7 (was <=5):** apply when the minimum required experience is 7 years or fewer (or a range whose low end is <= 7). Still skip 8+ years, pure people-management, Principal/Director/VP/Staff. **Amazon SDE III / Senior SDE / L6 stays skipped** even at 5+ years.
- **2. Adjacent stack OK:** Go, Kotlin, C#, Ruby, LangChain/LangGraph on backend / full-stack / AI-application roles are no longer a skip. Resumes stay **100% honest** — never claim a language/framework the candidate has not used. Still skip pure C/C++, embedded, firmware, kernel, mobile (iOS/Android/Swift), PHP, SAP/Salesforce/ERP, no-sponsorship, clearance/federal/FedRAMP IL5.
- **3. Auto-apply AI/Agentic SWE and SWE-leaning Infrastructure/Platform** roles instead of holding them for manual review (supersedes the Dec 7 "hold all AI/ML Engineer roles" hold for AI/Agentic SWE). Still skip/hold security-team/SOC/SIEM, pure IT-ops/helpdesk, customer support, incident-command/pure ops. Form-question holds are unchanged.
- **4. EarlySignal title allowlist broadened:** AI Engineer, Member of Technical Staff, Product Engineer, Data Platform (Engineer), and hands-on Lead IC (Lead Engineer, Tech Lead, Technical Lead) pass the title gate. Manager/Director/VP/Principal/Staff Engineer/Intern/Sales/Support/Solutions/Recruiter stay excluded.
- **Runtime changes (shared machine):** `shared_config.yaml` (`senior_max_required_years: 5 -> 7`, `max_required_years: 7 -> 8` reject-at threshold, title_keywords additions, new `filter_relaxations_2026_12_18` block), `job-tracker/SHARED_RULES.md` (new top entry), `earlysignal/filters.yaml` (title_phrases additions, `recruiter` non-software reject, `max_required_years: 8`), `earlysignal/es_filters.py` (only "Member of Technical Staff" exempt from the `staff` level reject). New test `earlysignal/test_es_filters_relax_20261218.py`; `test_es_filters_hard2.py` years expectations updated to the <=7 cap. Backups suffixed `.bak-20261218-1805-relax`.
- **Activation:** `poller.py --daemon` (PID 728686) reloads filters.yaml/shared_config each cycle, but Python modules are loaded at start, so the Member of Technical Staff change needs a daemon restart (next start is before the 7:00 AM PT poll window). `poller.py` itself was not modified.
- **Not changed:** EarlySignal still drops DevOps/SRE/Cloud Engineer titles via the 2026-12-07 "only SE/SWE/SDE" title patterns; SWE-leaning infra roles titled "Software Engineer, Infrastructure/Platform" pass as before.

## 2026-12-18 — EarlySignal: SmartRecruiters Poller Integration (Sai approved, [t145u])
- **Decision:** Add SmartRecruiters to EarlySignal's poller using the public JSON API (no new bot).
- **API:** `GET https://api.smartrecruiters.com/v1/companies/<token>/postings?limit=100&offset=N&country=us` (server caps limit at 100; `country=us` is honored; results are newest-first by `releasedDate`). Detail/JD: `.../postings/<id>` → `jobAd.sections` (companyDescription, jobDescription, qualifications, additionalInformation).
- **Fields:** `id` → job_id, `name` → title, `location.fullLocation` (+ Remote flag) → locations, `location.country` → country_codes, `releasedDate` → posted_at with `posted_at_precision: exact`. Apply URL: `https://jobs.smartrecruiters.com/<token>/<id>` (verified live).
- **Paging cap:** US only, newest first; stop when a page ends older than 8 days or after 6 pages (600 postings). Config: live `shared_config.yaml` → `earlysignal_polling.smartrecruiters {country, page_size, max_pages, stop_after_days}`.
- **Scheduling:** SmartRecruiters boards use the heavy (paged) fetch pool and their existing tier interval (rest 60 min, B 30 min, A 10 min). Errors use the same per-board backoff as other ATS; a partial first listing is not baselined.
- **Pruning funnel:** 822 SmartRecruiters rows in `data/careers_map.csv` → 765 unique board tokens → 581 non-staffing (184 excluded via sponsors_master `latency_skip`, `staffing_flagged_20261208.csv`, blocklists, staffing-name rules) → 67 with ≥1 US posting in the last 60 days → **60 enabled** after excluding 7 staffing/consulting/outsourcing firms (Allegis Global Solutions, Zillion Technologies, BETSOL, Sutherland, Talan, Endava, Logic20/20). Empty/abandoned shells (e.g., Uber 0 jobs; Wayfair, ByteDance, Sonsoft, Integrated Resources last posted 2017–2018) dropped.
- **Enabled examples:** AbbVie, Turner & Townsend, Equinox, Public Storage, Intuitive Surgical, Harvard University, Red Bull, Arista Networks, Freshworks, Experian, Solidigm, Mirantis, Wise, Nielsen, Optimizely, Canva, Microchip, DNAnexus, Jitterbit.
- **First cycle (2026-12-18 5:22 PM PT, targeted SmartRecruiters-only run outside the 7 AM–5 PM window):** 60/60 boards polled, 0 errors, 3,245 US postings listed, 2,933 older postings baselined as seen, 312 fresh (<24h) postings screened, 0 passed filters (mostly non-SWE/manager titles; one Intuitive Senior Software Engineer rejected for 8+ yrs). `early_matches.jsonl` unchanged. All 60 boards recorded in `state.json` baselined_boards.
- **Daemon:** restarted cleanly after the baseline; new PID 728686 (old 6646), idling outside the poll window as configured. Live board feed is now 1,992 boards (1,988 active).
- **Runtime files (shared machine, not in this repo):** `earlysignal/es_extract.py`, `earlysignal/poller.py`, `earlysignal/filters.yaml` (allowed_ats), `shared_config.yaml`, `data/careers_map.csv`, `data/poll_ready_boards.json`; backups suffixed `.bak-20261218-1720-smartrecruiters`.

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

## 2026-12-24 — Queue processing, latency metrics, no backfill of older held jobs (Sai 1:51 AM CT)
- **No backfill (LOCKED):** "Do not backfill the older held jobs. Leave them as is." The 280 `attention_items` with `source='backfill_parked'` and their backfill held jobs must not be inserted, updated, deleted, unparked, resumed, or enqueued.
- **JobOps request queue:** `public.jobops_request_queue` is a durable FIFO queue (priority desc, id asc). RPCs: `enqueue_jobops_request`, `claim_jobops_requests` (FOR UPDATE SKIP LOCKED, reclaims claims older than 60 min), `finish_jobops_request`. Runtime CLI: `h1b_db.py request-enqueue | request-claim | request-finish | request-list`. JobOps enqueues incoming requests and drains them in order on each wake (webhook, Gmail trigger, or explicit command). No poller.
- **Attention resume queue:** `public.attention_resume_queue` (seq = FIFO by time ready). Triggers `attention_items_40_resume_queue` and `jobs_40_resume_queue` keep it in sync. View `v_attention_resume_queue`. `claim_attention_resume` now claims the next queued items in seq order. A released claim re-enters at its original seq. Parked backfill holds, Amazon identity verification, and dismissed items are never queued.
- **Latency metrics:** `public.job_latency_metrics`, written by trigger `jobs_50_latency_metrics` when a job becomes `submitted`. New nullable `jobs.posted_at_precision`. post->apply is computed only when precision is `exact`; if `posted_at` is missing only detect->apply is recorded. Views `v_job_latency_overall`, `v_job_latency_summary`. Shared summary: `/workspace/h1b_system/metrics/application_latency_summary.json` (`h1b_db.py latency-metrics`). Existing submitted rows were copied read-only (`history_seed_readonly`); jobs rows were not changed.
- SQL: `docs/sql/2026-12-24_job76_queue_processing_and_latency_metrics.sql`.
