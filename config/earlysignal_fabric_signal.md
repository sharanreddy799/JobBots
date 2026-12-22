# EarlySignal Microsoft Fabric / OneLake keyword signal (added 2026-12-21)

Requested by Sai (relayed by the LinkedIn agent, 2026-12-21): track Microsoft Fabric / OneLake engineering openings across H-1B sponsor companies.

Runtime files live on the shared machine under `/workspace/h1b_system/earlysignal/` (not stored in this repo): `filters.yaml`, `es_filters.py`, `poller.py`, `alert_ingest.py`, `test_es_fabric_signal.py`. Backups are suffixed `.bak-20261221-fabric`.

## Signal
- Config block `high_priority_keyword_signals` in `filters.yaml`:

```yaml
high_priority_keyword_signals:
  enabled: true
  signals:
    - tag: fabric_signal
      priority: high
      patterns:
        - '\bmicrosoft[\s\-]+fabric\b'
        - '\bms[\s\-]+fabric\b'
        - '\bone[\s\-]?lake\b'
```

- Matching is case-insensitive and uses word boundaries, so plain "fabric" (clothing, Azure Service Fabric, network fabric) does not match.
- Text checked: job title + job description + snippet.
- Code: `es_filters.keyword_signals()` / `apply_keyword_signals()`. `poller.py` and `alert_ingest.py` call it only after every hard filter has passed (title allowlist, US-only, sponsorship/clearance, years <= 7, blacklist, freshness/dedupe). A match sets queue `priority` to `high` and adds `signals: ["fabric_signal"]` to the queue and detections records.
- It ranks and tags only. It never lets a rejected posting through, and it does not change any poll interval or the 5-minute watch schedule.

## Coverage audit (2026-12-21)
- All 36 H-1B sponsor companies in the LinkedIn Fabric scan (`hits.json`) are already in `data/poll_ready_boards.json`.
- Microsoft is polled through the bespoke Microsoft careers board (every 10 min). UiPath (ashby/uipath, tier C) and Sazabi (ashby/sazabi, tier nonsponsor) are already polled.
- No supported, verified board found for: LSEG (Workday `lseg.wd3.myworkdayjobs.com/Careers`, but the endpoint returned HTTP 429 when checked), Milliman (UKG/UltiPro), Lumen (Eightfold), IFS (careers page HTTP 429), Osmos (careers page did not load; nonsponsor tier).
- No boards were added or re-tiered. Tiers: A = Snowflake, Esri, SpaceX, Anduril (+ Microsoft bespoke); C = WatchGuard, Coalesce, D.A. Davidson, Strata, Xebia, UiPath; rest = most others (hot-rest 20 min or 60 min).

## Activation
`filters.yaml` reloads every cycle, but the Python changes load only when the poller daemon restarts. Until the daemon is restarted, new queue records will not carry the Fabric boost.
