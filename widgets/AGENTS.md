# JobBots widgets — agent context

Read this before changing the iPhone, Mac desktop, or Mac menu-bar widgets. Human setup notes also live in [`README.md`](README.md). Dashboard API and metric rules live in [`dashboard/AGENTS.md`](../dashboard/AGENTS.md). Visual rules for the dashboard live in [`dashboard/DESIGN.md`](../dashboard/DESIGN.md).

Work on monthly branch `month-2026-12`. Open pull requests against `month-2026-12`. Do not target or push widget work to `main`.

## Why this exists

- Glanceable iPhone + Mac desktop observability for JobBots with **zero extra LLM/bot usage**. Widgets read the public, Vercel CDN-cached `GET /api/metrics` endpoint. They do not wake JobOps, EarlySignal, Tsenta, ApplyEngine, or any other agent, and they do not add a new polling loop against Supabase.
- Strict agent isolation: widgets are a **read-only consumer** of the dashboard API. They never talk to bots, never write Notion/Supabase, and never hold secrets, cookies, or personal tokens.
- **Scriptable first**: one JS file gives iPhone Home Screen and Lock Screen widgets immediately, plus automatic macOS Desktop mirroring through macOS **Use iPhone Widgets**. No Xcode project and no $99/yr Apple Developer Program. Keep the `/api/metrics` contract stable so a native SwiftUI WidgetKit app can replace Scriptable later without changing the dashboard.

Successful dashboard responses already send `Cache-Control` / `CDN-Cache-Control`: `public, s-maxage=30, stale-while-revalidate=60`. Widget refreshes should keep using that cached public URL. Do not add `?refresh=1` from widgets.

## Files

- [`ios/jobbots-widget.js`](ios/jobbots-widget.js) — single self-contained Scriptable script. Families: `small`, `medium`, `large`, `accessoryRectangular`, `accessoryInline`. When `open_attention_count` is above zero, the widget URL is `/needs`.
- [`ios/jobbots-needs.js`](ios/jobbots-needs.js) — Scriptable list of public `attention_items`. Each row shows company + role, one plain-English ask, and a due date when present. Raw bot summaries stay off this list. Tapping a row opens `/needs?id=`. No secrets.
- [`ios/smoke-test.mjs`](ios/smoke-test.mjs) — Node mock of Scriptable globals; covers all five families plus offline cache fallback.
- [`macos/jobbots.5m.sh`](macos/jobbots.5m.sh) — optional SwiftBar/xbar plugin. Filename `.5m` means refresh every 5 minutes. Uses `curl` + `python3` only (`jq` is not required).
- [`README.md`](README.md) — human install guide.

Default live URLs (Sai’s deployment):

```text
DASHBOARD_URL = https://jobbots-dashboard.vercel.app
METRICS_BASE  = https://jobbots-dashboard.vercel.app/api/metrics
```

The Scriptable script names these `DASHBOARD_URL` and `METRICS_BASE`. The SwiftBar plugin names them `DASHBOARD_URL` and `METRICS_URL` (`METRICS_URL` already includes `?range=7d`). Treat those as the widget `API_BASE`.

## Setup

### Sai (current JobBots)

1. iPhone: install Scriptable, paste `ios/jobbots-widget.js` into a script named **JobBots**, add a Scriptable Home Screen widget, set Script to JobBots. Optional Parameter: `7d` (default), `14d`, `30d`, or `all`. Lock Screen uses the same script with Rectangular or Inline.
2. Mac desktop (Sonoma/Sequoia): same Apple ID as the iPhone, Wi-Fi + Bluetooth on, **System Settings → Desktop & Dock → iPhone Widgets**, then Edit Widgets and add JobBots. Scriptable still runs on the iPhone; the Mac mirrors it.
3. Optional Mac menu bar: install SwiftBar or xbar, copy `macos/jobbots.5m.sh` into the plugin folder, `chmod +x jobbots.5m.sh`, refresh SwiftBar.

Tap / **Open dashboard** goes to `DASHBOARD_URL`. No API keys.

### New person cloning JobBots

1. Deploy **their** dashboard from `dashboard/` (see [`dashboard/AGENTS.md`](../dashboard/AGENTS.md) and [`dashboard/README.md`](../dashboard/README.md)). Production branch for this work is `month-2026-12`.
2. Point the widgets at that deployment:
   - In `ios/jobbots-widget.js`, set `DASHBOARD_URL` to their Vercel URL and `METRICS_BASE` to `{that origin}/api/metrics`.
   - In `macos/jobbots.5m.sh`, set `DASHBOARD_URL` and `METRICS_URL` the same way (`METRICS_URL` should keep `?range=7d` unless they want another default).
3. Reinstall the Scriptable script / SwiftBar plugin from the edited files. Optional Scriptable Parameter remains `7d` / `14d` / `30d` / `all`.
4. Do not copy Sai’s Gmail, Notion IDs, or any secret into widget files. The public metrics URL is enough.

## Architecture and data contract

Widgets consume this subset of `GET /api/metrics?range=…`:

| Field | Use |
|---|---|
| `updated_at_pt` | Live/stale clock |
| `kpis.submitted_today` | Today count |
| `kpis.submitted_7d` | Rolling 7-day submitted total |
| `kpis.submitted_in_range` | Range total when Parameter is not `7d` |
| `kpis.open_attention_count` | **Needs You** badge / menu-bar attention count |
| `kpis.median_latency_min` | Primary median apply latency; `-1` means no samples |
| `kpis.median_exact_post_latency_min` | Fallback latency |
| `kpis.median_detect_latency_min` | Second fallback latency |
| `traction_in_range` | Traction count |
| `daily[]` | Last 7 buckets for the mini bar chart (`submitted`, `traction`, `label`) |
| `recent_jobs[]` | Large widget: 3 rows (keeps the Large family inside the iOS height budget); SwiftBar: 6 rows. Uses `company`, `title`, `status`, `submitted_pt` / `updated_pt` / `detected_pt`, and `url` on SwiftBar |

Latency display: `< 60` → `11m`; otherwise `1h 05m`. Missing/`-1` → `—`.

Offline:

- Scriptable writes the last successful JSON with `FileManager.local()` to `jobbots-metrics-{range}.json` in the local documents directory. On network failure it renders the cache and a **stale** indicator. If a non-`7d` cache is missing, it may fall back to the `7d` cache. Never render a blank widget.
- SwiftBar caches to `${TMPDIR:-/tmp}/jobbots-metrics-7d.json` and labels the menu **stale** when serving cache.

Aesthetic (widget surfaces, distinct from the dashboard canvas tokens):

- Background `#09090B`; surface `#111114`
- White/zinc type; emerald live dot; rose/amber **Needs You** when `open_attention_count > 0`
- Violet/indigo applied bars; emerald traction marks
- No secrets in source, query strings, or cache files

Do not change `/api/metrics` math from this folder. If a widget needs a new field, add it on the dashboard with a matching metric test, then consume it here.

## Verification

Before opening or updating a widgets PR, run from the repo root:

```bash
node --check widgets/ios/jobbots-widget.js
node widgets/ios/smoke-test.mjs
node --check widgets/ios/jobbots-needs.js
node widgets/ios/needs-smoke-test.mjs
bash -n widgets/macos/jobbots.5m.sh
```

`node --check` must stay valid for a classic `.js` Scriptable file (no top-level `await`). The smoke test mocks `ListWidget`, `DrawContext`, `Color`, `Font`, `Size`, `Point`, `Rect`, `Path`, `Request`, `FileManager`, `Script`, `config`, and `args`.
