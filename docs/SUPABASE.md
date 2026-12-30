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

`public.attention_items` columns: `id` (text primary key), `kind`, `needs_sai`, `company`, `summary`, `question`, `job_ids` (text array), `status` (`open`, `resolved`, `dismissed`), `updated_at`. Optional `plain_ask` (nullable text) is a one-sentence human ask for the Needs page and widgets; when it is null the dashboard derives that line.

Indexes: `attention_items_open_needs_sai_idx` on `(needs_sai, status, updated_at)` and `attention_items_company_idx` on `(company)`.

`user_blockers.json` stays a mirror until SystemObserver reads the table. Do not store these blockers on `public.jobs`: one blocker can cover several postings, or none.

Open items that need Sai:

```sql
SELECT id, kind, company, summary, question, job_ids, updated_at
FROM attention_items
WHERE needs_sai = true AND status = 'open'
ORDER BY updated_at DESC;
```


## Clear contract for `attention_items` (since 2026-12-23 8:05 PM CT)

Sai cleared attention items through SystemObserver, but the held applications did not finish, because no bot was reading resolutions in `attention_items` or `user_blockers.json`. This contract makes a clear take effect through SQL alone.

- **How SystemObserver clears an item:** set `needs_sai = false` and leave `status = 'open'` (or set any status other than `dismissed`), and write Sai's answer into `summary`.
- **What counts as cleared:** `needs_sai = false AND status IN ('open','held')`, or `status = 'resolved'` while a linked `jobs` row is still `held`.
- **Who polls:** the JobOps poller `/workspace/h1b_system/scripts/poll_attention_resolutions.py`, plus TsentaBot and ApplyEngine on their own runs. They read the cleared-items query and `/workspace/h1b_system/attention_resume_queue.json`, then resume and finish the related held applications without asking again.
- **After the application finishes:** the lane sets `jobs.status` to `submitted` or `skipped`, then sets the attention row to `status = 'resolved'` and moves the `user_blockers.json` entry to `resolved`.
- **Stale items:** if every linked job is already submitted or skipped, mark the item resolved instead of reapplying.
- **Excluded:** `dismissed` items, and parked Amazon identity verification (`amazon-identity-verification`, low priority). Braintrust `braintrust-why-essay` stays held until Sai writes the answer in his own words; that question says DO NOT use AI.
- **New holds:** every new hold that needs a decision must be inserted into `attention_items` with its `job_ids`, not only written to `user_blockers.json` or tracker notes.
- **Matching job ids:** `attention_items.job_ids` can hold a bare requisition id (`R262568`) while `jobs.job_id` holds a Workday path (`/job/..._R262568`). Match on `job_id`, a `_<id>` suffix, or `apply_url`.
- **Pagination:** PostgREST returns at most 1000 rows per request. Page through results or filter server-side (`status=eq.held`).

Clear an item (SystemObserver):

```sql
UPDATE attention_items
SET needs_sai = false,
    summary = '<answer from Sai>',
    updated_at = now()
WHERE id = '<item id>'
RETURNING id, needs_sai, status;
```

Cleared items for the pollers:

```sql
SELECT id, kind, company, summary, question, job_ids, status, needs_sai, updated_at
FROM attention_items
WHERE status <> 'dismissed'
  AND id <> 'amazon-identity-verification'
  AND ((needs_sai = false AND status IN ('open', 'held')) OR status = 'resolved')
ORDER BY updated_at;
```

Held `jobs` rows with no attention item (holds that were never recorded for a decision):

```sql
SELECT j.fingerprint, j.company, j.title, j.job_id, j.owner, j.updated_at
FROM jobs j
WHERE j.status = 'held'
  AND j.updated_at >= now() - interval '3 days'
  AND NOT EXISTS (
    SELECT 1 FROM attention_items a, unnest(a.job_ids) AS w(id)
    WHERE j.job_id = w.id OR j.job_id LIKE '%\_' || w.id OR j.apply_url LIKE '%' || w.id
  );
```
