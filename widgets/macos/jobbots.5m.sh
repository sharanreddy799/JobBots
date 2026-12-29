#!/usr/bin/env bash
# JobBots SwiftBar / xbar plugin. Refreshes every 5 minutes via the filename.
# Fetches the public dashboard metrics API. No secrets or API keys.

set -euo pipefail

METRICS_URL="https://jobbots-dashboard.vercel.app/api/metrics?range=7d"
DASHBOARD_URL="https://jobbots-dashboard.vercel.app"
CACHE_FILE="${TMPDIR:-/tmp}/jobbots-metrics-7d.json"

payload=""
stale=0

if payload="$(curl -fsSL --max-time 12 -H "Accept: application/json" "$METRICS_URL" 2>/dev/null)"; then
  printf '%s' "$payload" >"$CACHE_FILE" || true
else
  if [[ -f "$CACHE_FILE" ]]; then
    payload="$(cat "$CACHE_FILE")"
    stale=1
  else
    echo "JobBots —"
    echo "---"
    echo "Could not load metrics"
    echo "Open dashboard | href=${DASHBOARD_URL}"
    exit 0
  fi
fi

export JOBBOTS_PAYLOAD="$payload"
export JOBBOTS_STALE="$stale"
export JOBBOTS_DASHBOARD="$DASHBOARD_URL"

python3 - <<'PY'
import json
import os
import sys

raw = os.environ.get("JOBBOTS_PAYLOAD") or ""
stale = os.environ.get("JOBBOTS_STALE") == "1"
dashboard = os.environ.get("JOBBOTS_DASHBOARD") or "https://jobbots-dashboard.vercel.app"

def fail_menu(message):
    print("JobBots —")
    print("---")
    print(message)
    print(f"Open dashboard | href={dashboard}")
    sys.exit(0)

try:
    data = json.loads(raw)
except Exception:
    fail_menu("Metrics JSON could not be parsed")

if not isinstance(data, dict) or "kpis" not in data or data.get("error"):
    fail_menu("Metrics payload was incomplete")

kpis = data.get("kpis") or {}

def num(value, fallback=0):
    try:
        n = float(value)
    except (TypeError, ValueError):
        return fallback
    return n if n == n else fallback  # NaN guard

def pick_latency(k):
    for key in ("median_latency_min", "median_exact_post_latency_min", "median_detect_latency_min"):
        value = num(k.get(key), -1)
        if value >= 0:
            return value
    return -1

def format_latency(minutes):
    if minutes is None or minutes < 0:
        return "—"
    total = int(round(minutes))
    if total < 60:
        return f"{total}m"
    hours, mins = divmod(total, 60)
    return f"{hours}h {mins:02d}m"

def job_stamp(job):
    return job.get("submitted_pt") or job.get("updated_pt") or job.get("detected_pt") or ""

today = int(num(kpis.get("submitted_today"), 0))
submitted_7d = int(num(kpis.get("submitted_7d"), num(kpis.get("submitted_in_range"), 0)))
attention = int(num(kpis.get("open_attention_count"), 0))
traction = int(num(data.get("traction_in_range"), 0))
latency = format_latency(pick_latency(kpis))
updated = data.get("updated_at_pt") or ""

title = f"{today} · {submitted_7d}"
if attention > 0:
    title += f" · {attention}"
if stale:
    title += " · stale"

print(title)
print("---")
print(f"Today submitted: {today}")
print(f"7d submitted: {submitted_7d}")
needs_href = dashboard.rstrip("/") + "/needs"
print(f"Needs you: {attention} | href={needs_href if attention > 0 else dashboard}")
print(f"Median apply latency: {latency}")
print(f"Traction: {traction}")
if updated:
    print(f"Updated: {updated}")
if stale:
    print("Showing cached metrics")
print("---")
print("Recent jobs")

jobs = data.get("recent_jobs") or []
if not jobs:
    print("No recent jobs")
else:
    for job in jobs[:6]:
        company = (job.get("company") or "Unknown").replace("|", "/")
        title_text = (job.get("title") or "").replace("|", "/")
        status = (job.get("status") or "").replace("|", "/")
        stamp = job_stamp(job).replace("|", "/")
        line = f"{company} · {status}"
        if title_text:
            line += f" · {title_text}"
        if stamp:
            line += f"  {stamp}"
        href = job.get("url") or dashboard
        print(f"{line} | href={href} length=60")

print("---")
if attention > 0:
    print(f"Open needs | href={needs_href}")
print(f"Open dashboard | href={dashboard}")
print("Refresh | refresh=true")
PY
