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
