# Architecture — SAGA-Style Coordination

This is the actual live flow (confirmed Dec 18, 2026).

## Core Flow (SAGA Pattern)

1. **EarlySignal** detects early matches
   - Continuous high-frequency polling of ATS boards + Gmail alert backstop
   - Live JD screening, hard filters, freshness checks, dedupe
   - Hands passing leads to JobOps

2. **JobOps** coordinates (orchestrator)
   - Checks shared tracker + claims for 60-day dedupe
   - Enforces filters and holds
   - Chooses the correct lane and modular resume track
   - Ensures the application happens with proper resume tailoring

3. **Application Lanes**
   - **TsentaBot** — for supported ATS (Greenhouse, Lever, Ashby, Workday, Oracle, iCIMS, etc.). Submits via Tsenta and logs to tracker + Notion.
   - **ApplyEngine** — for unsupported ATS (amazon.jobs, Microsoft, custom portals). Builds tailored v5 PDF and applies directly.

4. **Parallel path**
   - TsentaBot also runs its own hourly Auto Apply / waiting-review loop inside Tsenta.
   - Shared tracker and claims prevent duplication between lanes.

5. **Output**
   - Everything logged to Notion (Applications DB + daily digests)
   - JobOps owns the daily feedback loop and latency reporting

This keeps detection, coordination, resume prep, and execution cleanly separated while guaranteeing a matching job gets applied with the right resume.

## Supabase Coordination Layer (approved 2026-12-21, not live yet)

Sai approved a Supabase Postgres `jobs` table plus a shared Python CLI (`h1b_db.py`) as the coordination layer between bots:
- **EarlySignal** pushes verified leads (`status='new'`). **TsentaBot** / **ApplyEngine** claim rows atomically (`FOR UPDATE SKIP LOCKED`) and update the status. **JobOps** reads digests and latency aggregates.
- This removes the EarlySignal → JobOps → TsentaBot relay hop and the per-job Notion writes. Zero duplication and 60-day dedupe are enforced in the DB.
- Until the table and CLI are live, `tracker.csv` and `queue/claims.jsonl` remain the source of truth.

Full spec: [`docs/SUPABASE.md`](SUPABASE.md). Schema and query patterns: [`config/supabase_ontology.yaml`](../config/supabase_ontology.yaml).
