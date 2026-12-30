# JobBots Metrics Dashboard — agent context

Read this before changing the live metrics dashboard. Human setup notes also live in [`README.md`](README.md). Visual rules live in [`DESIGN.md`](DESIGN.md). Metric rules match the snapshot script that previously powered the JobBots Live Metrics page. Glanceable clients live in [`widgets/AGENTS.md`](../widgets/AGENTS.md); they consume the public `/api/metrics` snapshot and must stay secret-free.

Work on monthly branch `month-2026-12`. Open pull requests against `month-2026-12`. Do not target or push dashboard work to `main`.

## Architecture

- App: Next.js App Router + TypeScript in `dashboard/`.
- UI: `dashboard/app/page.tsx` renders the client dashboard in `dashboard/components/DashboardApp.tsx`.
- Needs: `dashboard/app/needs/page.tsx` lists open `attention_items` and saves Answer, Done, or Skip. `GET`/`POST /api/needs` require the `NEEDS_PAGE_SECRET` cookie. Answer writes `answer_text`, `answered_by=Sai`, `answer_source=sai_chat`, `needs_sai=false`. Done resolves the row. Skip dismisses the row and marks a linked non-backfill held job `skipped`. No chat thread.
- API: `GET /api/metrics` in `dashboard/app/api/metrics/route.ts`.
  - Server-only. Reads `process.env.SUPABASE_API_KEY`.
  - Sends the key to Supabase as both `apikey` and `Authorization: Bearer …`.
  - Never put the key in client code, `NEXT_PUBLIC_*` env vars, or browser responses.
  - Successful responses send `Cache-Control` and `CDN-Cache-Control`: `public, s-maxage=30, stale-while-revalidate=60`.
  - `?refresh=1` (manual Refresh) and every 503/502/error response send `Cache-Control: no-store`.
  - Missing key in production → HTTP 503 `{ code: "missing_key" }` and a setup error in the UI.
  - Missing key in `next dev` only → preview fixture snapshot with `source: "fixture"`. Production stays live-only.
  - Upstream failure → HTTP 502 `{ code: "upstream" }`.
- Data access: `dashboard/lib/supabase.ts` pages PostgREST at 1000 rows (`limit`/`offset`).
- Snapshot builder: `dashboard/lib/metrics.ts`. Keep this file aligned with the data contract below.
- Types: `dashboard/lib/types.ts`.
- Tests: `dashboard/lib/metrics.test.ts`.

Default Supabase REST base:

```text
${process.env.SUPABASE_URL || "https://kbfncgvdhlehlqdjirif.supabase.co"}/rest/v1
```

If `SUPABASE_URL` already ends in `/rest/v1`, do not append it again.

## Data contract and rules

Tables: `public.jobs`, `public.attention_items`.

Jobs query window: last 14 days, matching any of `detected_at`, `updated_at`, or `applied_at`. Selected columns:

`fingerprint, company, title, status, ats, location, detected_at, applied_at, updated_at, posted_at, owner, notes, apply_url`

Attention queries:

- Open decisions: `needs_sai=eq.true` and `status=eq.open`
- Traction (including non-open rows): `kind=in.(recruiter_email,interview_reminder,interview,phone_screen,assessment,offer)` and `status=neq.dismissed`, windowed by `updated_at` for ranged views

Selected columns:

`id, kind, company, summary, question, status, needs_sai, source, resume_state, updated_at, plain_ask, job_ids, job_fingerprints`

Open attention cards show company + role, one plain-English ask, and a short due date. Raw `summary` stays behind Details on the dashboard and is omitted from widgets. Duplicate company+job+ask rows collapse to one card. Hide `needs_sai=false`, parked Amazon identity holds, and ids starting with `resumewaketest-`.

Rules:

1. Bucket every timestamp on the `America/Los_Angeles` (PT) calendar day.
2. Daily volume and “today” KPIs use event time:
   - `submitted`: `applied_at`, else `updated_at`, else `detected_at`
   - other statuses: `updated_at`, else `detected_at`
3. Headline KPIs: Submitted Today (PT), Skipped Today, Failed Today, Submitted in the selected range (`submitted_in_range`; keep `submitted_7d` as the rolling 7-day count), Median post → apply latency (minutes) over the selected range, Open Attention Items. Range-scoped KPIs and charts honor active `lane` / `ats` / `q` filters.
4. Median latency: submissions whose `applied_at` falls in the selected range. Primary metric is `posted_at → applied_at` when both exist and apply is not before post. If `posted_at` is missing or invalid, fall back to `detected_at → applied_at` and mark the row `latency_source=detect`. Date-only posts are `posted_at_precision=day`, or midnight UTC/PT when precision is null. Keep detect-to-apply as the secondary metric. Drop missing or negative values. No samples → `-1`.
5. Skip/block reasons: skipped + failed jobs in the 14-day window, first matching bucket wins:
   - `PERM / #LI-DNI`
   - `Account Required`
   - `No Sponsorship`
   - `Contract`
   - `Experience / Stack`
   - `Other`
6. Exclude historical parked backfill jobs: `status == "held"` and notes start with `backfill` (case-insensitive).
7. Recent jobs also drop any row whose notes start with `backfill`. Keep the newest 40 by latest of `updated_at` / `applied_at` / `detected_at`.
8. Exclude attention items with `source == "backfill_parked"`.
9. Exclude parked Amazon identity items: blob of `id`, `company`, `summary`, `question`, `source` contains `amazon` and (`identity` or `verification` or `parked`).
10. Daily volume includes `traction`: traction-kind attention items bucketed by the PT date of `updated_at`. Dismissed rows are excluded. Snapshot totals `applied_in_range` (submitted jobs in range) and `traction_in_range`.
11. KPI daily counts still include submitted/skipped/failed rows whose notes start with `backfill`, unless they were already dropped as held parked backfill. Recent jobs hide those backfill rows.
12. Lane throughput is grouped from `jobs.owner` (`tsenta`, `applyengine`, or unassigned). Recent jobs include `lane`. Latency buckets cover detect → submit minutes in the 14-day window.

`GET /api/metrics` accepts `range` (`7d` default window remains `14d` when omitted, plus `30d`, `90d`, `all`), `page`, `pageSize`, `status`, `lane`, `ats`, `q`, and `refresh`. The snapshot also returns `feed`, `ats_options`, `early_signal`, `applied_in_range`, and `traction_in_range`.

EarlySignal telemetry is computed from `jobs.detected_at`, `jobs.updated_at`, and `jobs.status`. There is no `created_at` column. `searching` means a job is currently `new`, was detected in the last 15 minutes, or was claimed in the last 15 minutes. Stale `claimed` rows do not keep the radar active.

UI expectations: Linear cockpit. On `lg` and wider the page is a single non-scrolling screen (`h-dvh overflow-hidden`). Mobile may scroll. Keep the main view calm: hover tooltips for KPIs/charts, click a row to open the detail inspector. Changing the date range shows a loading state until the new snapshot arrives, and stale in-flight responses must not replace the latest range. Follow [`DESIGN.md`](DESIGN.md).

## Design system

Mandatory. Before changing components or styles, read [`DESIGN.md`](DESIGN.md). That file is the Linear design analysis and is the visual source of truth.

The dashboard follows the Linear analysis from `VoltAgent/awesome-design-md`:

- Canvas `#010102`; surfaces `#0f1011`, `#141516`, `#18191a`
- Hairlines `#23252a` and `#34343a`
- Ink `#f7f8f8`; muted `#8a8f98`
- Accent `#5e6ad2` / hover `#828fff` for primary CTA, focus, and active states only
- Inter as the grotesque substitute; display numbers use negative tracking; metrics use `tabular-nums`

Anti-slop guardrails:

- No neon or purple gradient fills
- No heavy glow shadows
- No emoji icons
- Desktop must remain a single-screen cockpit at 1280×800 and 1440×900
- Always check `dashboard/DESIGN.md` before changing components or styles

## CI and Vercel

GitHub Actions: [`.github/workflows/dashboard-ci.yml`](../.github/workflows/dashboard-ci.yml)

- Runs on push and pull_request to `month-2026-12`
- Path filters: `dashboard/**` and the workflow file
- Steps: `npm ci`, `npm run typecheck`, `npm run build` in `dashboard/`

Vercel project: `jobbots-dashboard`

- Root Directory: `dashboard`
- Framework: Next.js
- Production branch for this work: `month-2026-12` (never `main`)
- Required env var: `SUPABASE_API_KEY`
- Required for `/needs`: `NEEDS_PAGE_SECRET`
- Optional env var: `SUPABASE_URL`
- Do not commit secrets. Local keys go in `dashboard/.env.local` (gitignored).

## Local commands

```bash
cd dashboard
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

Before opening or updating a dashboard PR, run:

```bash
cd dashboard && npm run typecheck && npm test && npm run build
```

Change metric math only with a matching unit test. Keep `/api/metrics` server-only. Cache successful CDN responses for 30s; never cache errors or `?refresh=1`.
