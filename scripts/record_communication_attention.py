#!/usr/bin/env python3
"""Record one high-signal recruiter/interview/Tsenta email in public.attention_items.

Event-driven only: called by the Gmail routine when a matching message arrives.
No poller. Idempotent on (gmail account, gmail message id).

Usage:
  python3 record_communication_attention.py \
    --kind recruiter_email|tsenta_message \
    --account saikaram2008@gmail.com \
    --message-id <gmail message id> \
    --summary "..." \
    [--company "..."] [--question "..."] [--subject "..."] [--from "..."] \
    [--dry-run]

Prints one JSON line: inserted | exists | dry_run | error.
Never prints secrets. Never replies to mail.
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = (os.environ.get("SUPABASE_URL") or "https://kbfncgvdhlehlqdjirif.supabase.co").rstrip("/") + "/rest/v1"
KINDS = ("recruiter_email", "tsenta_message")
ACCOUNTS = {
    "saikaram2008@gmail.com": "jobs",
    "saisharank2008@gmail.com": "second",
    "sharanreddy799@gmail.com": "primary",
    "saisharank360@gmail.com": "third",
}


def die(msg, code=2):
    print(json.dumps({"result": "error", "error": msg}))
    sys.exit(code)


def req(method, path, body=None, prefer=None):
    key = os.environ.get("SUPABASE_API_KEY")
    if not key:
        die("SUPABASE_API_KEY not set")
    data = None if body is None else json.dumps(body).encode()
    headers = {
        "apikey": key,
        "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
    }
    if prefer:
        headers["Prefer"] = prefer
    r = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as resp:
            raw = resp.read().decode()
            return resp.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        detail = e.read().decode()[:400]
        die(f"HTTP {e.code}: {detail}")


def item_id(kind, account, message_id):
    prefix = "recruiter" if kind == "recruiter_email" else "tsenta"
    acct = ACCOUNTS.get(account.lower(), "other")
    mid = "".join(c for c in message_id if c.isalnum())
    return f"{prefix}-{acct}-{mid}"


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--kind", required=True, choices=KINDS)
    p.add_argument("--account", required=True)
    p.add_argument("--message-id", required=True)
    p.add_argument("--summary", required=True)
    p.add_argument("--company", default=None)
    p.add_argument("--question", default=None)
    p.add_argument("--subject", default=None)
    p.add_argument("--from", dest="sender", default=None)
    p.add_argument("--dry-run", action="store_true")
    a = p.parse_args()

    account = a.account.strip().lower()
    if account not in ACCOUNTS:
        die("account must be one of: " + ", ".join(ACCOUNTS))
    summary = " ".join(a.summary.split())
    if not summary:
        die("summary is empty")
    # Keep the row short and free of one-time codes.
    if len(summary) > 600:
        summary = summary[:597] + "..."

    iid = item_id(a.kind, account, a.message_id)
    row = {
        "id": iid,
        "kind": a.kind,
        "needs_sai": True,
        "status": "open",
        "source": "gmail_trigger",
        "company": a.company,
        "summary": summary,
        "question": a.question,
    }
    if a.dry_run:
        print(json.dumps({"result": "dry_run", "row": row}))
        return

    q = "/attention_items?id=eq." + urllib.parse.quote(iid, safe="") + "&select=id,kind,status,needs_sai,resume_state"
    _, existing = req("GET", q)
    if existing:
        print(json.dumps({"result": "exists", "id": iid, "row": existing[0]}))
        return

    status, inserted = req(
        "POST",
        "/attention_items",
        row,
        prefer="resolution=ignore-duplicates,return=representation",
    )
    if inserted:
        out = inserted[0] if isinstance(inserted, list) else inserted
        print(json.dumps({
            "result": "inserted",
            "id": iid,
            "kind": out.get("kind"),
            "status": out.get("status"),
            "needs_sai": out.get("needs_sai"),
            "resume_state": out.get("resume_state"),
        }))
        return
    _, again = req("GET", q)
    print(json.dumps({"result": "exists", "id": iid, "row": (again or [None])[0]}))


if __name__ == "__main__":
    main()
