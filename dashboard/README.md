# JobBots Metrics Dashboard

Live, mobile-friendly metrics for JobBots. The browser talks only to this app. The server queries Supabase and never exposes `SUPABASE_API_KEY`.

Agent maintenance notes: [`AGENTS.md`](AGENTS.md). Visual source of truth: [`DESIGN.md`](DESIGN.md) (Linear). Desktop is a single-screen cockpit; details open on hover or click.

## Local run

```bash
cd dashboard
cp .env.example .env.local   # then put the real key in .env.local
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

If `SUPABASE_API_KEY` is missing, `next dev` serves a local preview fixture so the UI can be reviewed. Production (`next start` / Vercel) stays live-only and returns HTTP 503 until the key is set.

Useful scripts:

- `npm run typecheck` — TypeScript check
- `npm test` — metrics unit tests
- `npm run build` — production build

## Environment variables

| Name | Required | Purpose |
|------|----------|---------|
| `SUPABASE_API_KEY` | Yes | Supabase REST key. Sent as `apikey` and `Authorization: Bearer …` from server routes only. |
| `SUPABASE_URL` | No | Defaults to `https://kbfncgvdhlehlqdjirif.supabase.co`. `/rest/v1` is appended when missing. |
| `NEEDS_PAGE_SECRET` | Yes for `/needs` | Password for the Needs page. The browser never receives the Supabase key. |

If `SUPABASE_API_KEY` is missing in production, `/api/metrics` returns HTTP 503 and the UI shows a setup error.

## Deploy on Vercel

Vercel project: `jobbots-dashboard`. Production branch for this work is `month-2026-12`, never `main`.

1. Import `sharanreddy799/JobBots` in Vercel.
2. Set **Root Directory** to `dashboard`.
3. Framework Preset: Next.js.
4. Add environment variable `SUPABASE_API_KEY` (and `SUPABASE_URL` if you are not using the default project).
5. Deploy. Production and preview URLs stay live as GitHub pushes land.

GitHub Actions workflow `.github/workflows/dashboard-ci.yml` runs on pushes and pull requests to `month-2026-12` when `dashboard/**` or the workflow file changes. It installs dependencies, runs the TypeScript check, and runs the production build.

## Metrics rules

The `/api/metrics` snapshot follows `dashboard_snapshot.py`:

- Tables: `jobs`, `attention_items`
- Dates bucketed in `America/Los_Angeles` (PT)
- Median post → apply latency over submissions in the selected range, with detect → apply kept as the secondary metric
- Skip / block reasons grouped with the same regex buckets
- Lane throughput grouped from `jobs.owner` (`tsenta`, `applyengine`, or unassigned)
- Historical `held` jobs whose notes start with `backfill` are excluded
- Recent jobs also drop any row whose notes start with `backfill`
- Attention items with `source=backfill_parked` and parked Amazon identity verification are excluded
- Volume includes daily traction from recruiter, interview, phone screen, assessment, and offer attention items
- Successful responses: `Cache-Control` and `CDN-Cache-Control` `public, s-maxage=30, stale-while-revalidate=60`
- `?refresh=1` and error responses: `Cache-Control: no-store`

Existing snapshot fields are unchanged. The payload also includes `lanes`, `latency_buckets`, `recent_jobs[].lane`, `range`, `feed`, `ats_options`, `early_signal`, and `source` (`live` or `fixture`).

Query params: `range` (`7d` \| `14d` \| `30d` \| `90d` \| `all`), `page`, `pageSize`, `status`, `lane`, `ats`, `q`, `refresh`. Default range is `14d`. Pass `refresh=1` to bypass the CDN cache.
