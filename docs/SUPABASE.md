# Supabase Coordination Layer

**Status:** Approved by Sai on 2026-12-21. This is the design spec only. The `jobs` table and `h1b_db.py` are **not built or wired yet**. Until they are live, `/workspace/job-tracker/tracker.csv` and `queue/claims.jsonl` stay the source of truth for dedupe and claims.

Machine-readable schema, per-bot operations, and SQL: [`config/supabase_ontology.yaml`](../config/supabase_ontology.yaml).

## Why
Bots currently coordinate through flat files and chat relays. The main token costs are:
- **Relay hops:** every fresh lead goes EarlySignal → JobOps → TsentaBot, which wakes JobOps just to forward it.
- **Per-job Notion writes:** each submitted or held job adds Notion calls on top of the tracker and claims files.
- **Repeated file scans:** bots re-read and append growing files (`tracker.csv` is 6,032 lines / 3.69 MB; `claims.jsonl` is 1,325 lines / 883 KB). Cost spikes when verbose rows get printed into context.

Supabase Postgres replaces these with one `jobs` table that bots reach through a single Python CLI. Postgres does the filtering, and the bot only sees the rows it asked for.

## `jobs` table (Supabase Postgres)
One row per job, keyed by `fingerprint`.

| Column | Type | Notes |
|--------|------|-------|
| `fingerprint` | text | **Primary key** (EarlySignal fingerprint) |
| `company`, `title` | text | normalized company + title used for 60-day dedupe |
| `job_id` | text | ATS requisition / posting id |
| `apply_url`, `ats`, `location` | text | |
| `posted_at`, `detected_at` | timestamptz | latency tracking |
| `status` | text | `new` \| `claimed` \| `submitted` \| `held` \| `skipped` \| `failed` |
| `owner` | text | `tsenta` \| `applyengine` (null until claimed) |
| `tsenta_app_id`, `resume_path` | text | |
| `applied_at`, `updated_at` | timestamptz | `updated_at` set on every write |
| `notes` | text | short; long notes stay out of hot queries |

**Indexes**
- `(company, title, updated_at)` and `(job_id)`: 60-day dedupe lookups.
- `(status, detected_at)`: queue claims (oldest `new` first).

## Python CLI (`h1b_db.py`)
- One shared CLI over Postgres (`psycopg`) or the Supabase PostgREST API.
- **Python-first, not step-by-step MCP queries.** Each call prints only the needed columns and rows (e.g. `LIMIT 5`, about 200–500 bytes), or a one-line result.
- Planned commands:
  - `push`: EarlySignal upserts a lead as `status='new'`.
  - `claim`: TsentaBot / ApplyEngine atomically take `new` rows and exit quietly when there are none.
  - `update`: the lane sets `submitted`, `held`, `skipped`, or `failed`.
  - `dedupe`: 60-day check.
  - `digest`: JobOps 24h summary.
  - `export` / `backfill`: sync and migration.
- Credentials (`SUPABASE_DB_URL` / service key) live in the Vault or environment only. Never commit them.

## Chunked backfill
- The script reads `tracker.csv` and `claims.jsonl` straight from disk and upserts in **500-row batches**: `INSERT ... ON CONFLICT (fingerprint) DO NOTHING` (or `DO UPDATE` when refreshing existing rows).
- The bot never loads the files into context. It sees only a one-line summary, e.g. `Synced 6,032 rows, 0 errors`.
- Run once to backfill, then optionally every night to keep `tracker.csv` / Notion in sync.

## Narrow SQL queries
- Bots select only the columns and rows they need, e.g. `SELECT fingerprint, company, title, apply_url FROM jobs WHERE status = 'new' ORDER BY detected_at LIMIT 5`.
- **Dedupe:** `ON CONFLICT (fingerprint)` plus the 60-day check on `job_id` or normalized `company + title`. This enforces zero duplication and 60-day dedupe atomically, with no file races.
- **Claims:** `FOR UPDATE SKIP LOCKED` lets only one lane claim a row. The claim is written before submit, and whoever claims first wins.
- **Fewer hops:** EarlySignal pushes to the DB and the lane claims directly, which removes the EarlySignal → JobOps → TsentaBot relay. JobOps still coordinates lane and resume-track decisions where rules require it.
- **Fewer Notion writes:** per-job Notion rows become an optional nightly `tracker.csv` / Notion summary sync. The daily digest comes from one `digest` query.

## Alignment with locked rules
- **Zero duplication / 60-day dedupe:** enforced by the PK, the dedupe indexes, and atomic claims (`shared_config.yaml` `apply_lanes.claim_rule`).
- **Resumes:** honest, one-page, v5 tailored resumes. `resume_path` only records which file was used.
- **AI-application questions:** always **No**, never held (`ai_application_questions`, locked).
- **Blacklist:** configurable in `shared_config.yaml`. Auger is personal to Sai. Check it before `push` or `claim`.
- **Apply lanes:** TsentaBot takes every ATS Tsenta supports. ApplyEngine is the fallback for unsupported ATS only.
- **Secrets:** Supabase credentials stay in the Vault or environment. `.gitignore` excludes `secrets/` and `*.env`.
- **Repo sync:** commit any change to this design, the schema, or the CLI to the current monthly branch.

## `attention_items` table (since 2026-12-23 4:21 PM CT)

Sai chose a Supabase table for user-facing blockers so SystemObserver can query them instead of reading `user_blockers.json`.

`public.attention_items` columns: `id` (text primary key), `kind`, `needs_sai`, `company`, `summary`, `question`, `job_ids` (text array), `status` (`open`, `resolved`, `dismissed`), `updated_at`.

Indexes: `attention_items_open_needs_sai_idx` on `(needs_sai, status, updated_at)` and `attention_items_company_idx` on `(company)`.

`user_blockers.json` stays a mirror until SystemObserver reads the table. Do not store these blockers on `public.jobs`: one blocker can cover several postings, or none.

Open items that need Sai:

```sql
SELECT id, kind, company, summary, question, job_ids, updated_at
FROM attention_items
WHERE needs_sai = true AND status = 'open'
ORDER BY updated_at DESC;
```
