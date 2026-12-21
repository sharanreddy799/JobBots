#!/usr/bin/env python3
"""h1b_db.py - thin Python CLI over the Supabase 'jobs' coordination table.

Stdlib only (urllib). Reads the service key from $SUPABASE_API_KEY (never printed).
Base URL: $SUPABASE_URL (default https://kbfncgvdhlehlqdjirif.supabase.co) + /rest/v1.
Every command prints compact one-line JSON (digest also supports --format text).

Commands: push | dedupe | claim | update | digest | backfill
Spec: docs/SUPABASE.md, config/supabase_ontology.yaml (branch month-2026-12).
"""
import argparse, csv, hashlib, json, os, re, statistics, sys, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

STATUSES = ("new", "claimed", "submitted", "held", "skipped", "failed")
OWNERS = ("tsenta", "applyengine")
RANK = {"submitted": 6, "held": 5, "claimed": 4, "skipped": 3, "failed": 2, "new": 1}
PT = timezone(timedelta(hours=-8))  # fallback for naive timestamps (close enough for dedupe windows)
try:
    from zoneinfo import ZoneInfo
    PT = ZoneInfo("America/Los_Angeles")
except Exception:
    pass


def die(msg, code=1):
    print(json.dumps({"error": str(msg)[:400]}))
    sys.exit(code)


def base_url():
    u = (os.environ.get("SUPABASE_URL") or "https://kbfncgvdhlehlqdjirif.supabase.co").rstrip("/")
    return u if u.endswith("/rest/v1") else u + "/rest/v1"


def req(method, path, body=None, prefer=None, want_headers=False):
    key = os.environ.get("SUPABASE_API_KEY")
    if not key:
        die("SUPABASE_API_KEY not set")
    h = {"apikey": key, "Authorization": "Bearer " + key, "Content-Type": "application/json"}
    if prefer:
        h["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(base_url() + "/" + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as resp:
            txt = resp.read().decode()
            out = json.loads(txt) if txt.strip() else None
            return (out, resp.headers) if want_headers else out
    except urllib.error.HTTPError as e:
        die(f"HTTP {e.code}: {e.read().decode()[:300]}")
    except urllib.error.URLError as e:
        die(f"network: {e.reason}")


def q(v):
    return urllib.parse.quote(str(v), safe="")


def now_iso():
    return datetime.now(timezone.utc).isoformat()


# ---------- normalization helpers ----------
def norm(s):
    return re.sub(r"\s+", " ", str(s or "").strip().lower())


def norm_key(s):
    return re.sub(r"[^a-z0-9]+", " ", str(s or "").lower()).strip()


def canon_url(u):
    u = str(u or "").strip().lower().rstrip("/")
    u = re.sub(r"^https?://(www\.)?", "", u)
    return u.split("#")[0]


def parse_ts(v):
    """Return ISO timestamptz string or None."""
    if v is None:
        return None
    s = str(v).strip()
    if not s:
        return None
    s2 = s.replace("Z", "+00:00")
    try:
        d = datetime.fromisoformat(s2)
    except ValueError:
        m = re.match(r"^(\d{4}-\d{2}-\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?", s)
        if not m:
            return None
        try:
            d = datetime.fromisoformat(m.group(1))
            if m.group(2):
                d = d.replace(hour=int(m.group(2)), minute=int(m.group(3)), second=int(m.group(4) or 0))
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=PT)
    return d.isoformat()


def ts_dt(v):
    p = parse_ts(v)
    return datetime.fromisoformat(p) if p else None


def parse_since(s):
    m = re.fullmatch(r"(\d+)\s*([hd])", (s or "24h").strip().lower())
    if not m:
        die("--since must look like 24h, 6h, 7d")
    n, unit = int(m.group(1)), m.group(2)
    return timedelta(hours=n) if unit == "h" else timedelta(days=n)


def norm_owner(o):
    o = norm(o)
    if o in ("tsenta", "tsentabot"):
        return "tsenta"
    if o in ("applyengine", "ae"):
        return "applyengine"
    return None


NOT_SUBMITTED = re.compile(r"not (applied|submitted|sent)|never submitted|review_rejected|rejected[- _]?by[- _]?us|rejected (at|in) (submit )?review|rejected_at_review|review rejected")


def norm_status(raw):
    """Map a free-text tracker/claims status to the jobs.status enum (or None for non-job rows)."""
    s = norm(raw)
    if not s:
        return "new"
    if s.startswith(("summary", "run-summary", "run summary")) or "run summary" in s:
        return None
    if s.startswith(("outreach", "linkedin lead", "linkedin-lead", "lead handed", "leads ", "to-vet", "note")):
        return None
    if NOT_SUBMITTED.search(s):
        if s.startswith(("held", "hold", "parked")):
            return "held"
        return "skipped"
    if s.startswith(("submitted", "applied", "completed", "sent", "done", "review checked + submitted", "superseded_applied")):
        if "optimizing" in s or "queued" in s or "awaiting" in s:
            return "claimed"
        return "submitted"
    if s.startswith(("likely rejected", "rejected", "assessment", "interview", "closed", "role ", "position ", "requisition",
                     "pre-screen", "pre screen", "codesignal", "screening", "video interview", "ai-led interview", "ai interview",
                     "recruiter", "recorded", "spark", "gallup", "under recruiter", "presented", "candidate", "call completed",
                     "status update", "update email", "response email", "action:", "paid interview", "offer")):
        if s.startswith("rejected") and ("refund" in s or "skip" in s):
            return "skipped"
        return "submitted"  # post-application outcome; original text kept in notes
    if s.startswith(("skipped", "skip", "dup", "duplicate", "tsenta-skipped", "superseded", "not ", "left parked")):
        return "skipped"
    if s.startswith(("failed", "error", "blocked", "walled", "submit unconfirmed")):
        return "failed"
    if s.startswith("in progress"):
        return "claimed"
    if s.startswith(("held", "hold", "on hold", "parked", "packet", "pending", "stuck", "escalated", "needs", "manual", "resume ready",
                     "resume approved", "left pending", "drafted", "in_progress_blocked")):
        return "held"
    if s.startswith(("claimed", "applying", "queued", "in flight", "in-flight", "approved", "submitting", "running", "sending",
                     "handoff", "routed", "rerouted", "released", "retrying")):
        return "claimed"
    if "hiring paused" in s:
        return "skipped"
    return "skipped"  # unmapped free-text history (recruiter emails, outreach replies): never leave claimable 'new'


def short(s, n=240):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s[:n] if s else None


def computed_fp(company, title, job_id, url):
    raw = "|".join([norm(company), norm(title), norm(job_id), canon_url(url)])
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()


# ---------- dedupe ----------
def find_dupes(fingerprint=None, job_id=None, company=None, title=None, days=60):
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    sel = "select=fingerprint,company,title,job_id,status,owner,updated_at"
    ors = []
    if fingerprint:
        ors.append(f"fingerprint.eq.{q(fingerprint)}")
    if job_id:
        ors.append(f"job_id.eq.{q(job_id)}")
    rows = []
    if ors:
        rows += req("GET", f"jobs?{sel}&or=({','.join(ors)})&updated_at=gte.{q(since)}&limit=5") or []
    if company and title and not rows:
        cand = req("GET", f"jobs?{sel}&company=ilike.{q(company.strip())}&updated_at=gte.{q(since)}&limit=200") or []
        tk = norm_key(title)
        rows += [r for r in cand if norm_key(r.get("company")) == norm_key(company) and norm_key(r.get("title")) == tk][:5]
    return rows


def cmd_dedupe(a):
    rows = find_dupes(a.fingerprint, a.job_id, a.company, a.title, a.days)
    print(json.dumps({"duplicate": bool(rows), "match": rows[0] if rows else None, "matches": len(rows)}, separators=(",", ":")))


# ---------- push ----------
def cmd_push(a):
    leads = []
    if a.json:
        v = json.loads(a.json)
        leads = v if isinstance(v, list) else [v]
    elif a.file:
        txt = open(a.file).read().strip()
        if txt.startswith("[") or txt.startswith("{"):
            v = json.loads(txt)
            leads = v if isinstance(v, list) else [v]
        else:
            leads = [json.loads(l) for l in txt.splitlines() if l.strip()]
    else:
        leads = [{}]
    flags = {"fingerprint": a.fingerprint, "company": a.company, "title": a.title, "job_id": a.job_id,
             "apply_url": a.apply_url, "ats": a.ats, "location": a.location, "posted_at": a.posted_at,
             "detected_at": a.detected_at, "notes": a.notes}
    out = []
    for lead in leads:
        d = dict(lead)
        for k, v in flags.items():
            if v is not None and len(leads) == 1:
                d[k] = v
        company, title = (d.get("company") or "").strip(), (d.get("title") or d.get("role") or "").strip()
        url = (d.get("apply_url") or d.get("url") or d.get("source_url") or "").strip()
        job_id = str(d.get("job_id") or "").strip() or None
        if not company or not title or not url:
            out.append({"action": "error", "reason": "company, title, apply_url required", "company": company, "title": title})
            continue
        fp = (d.get("fingerprint") or "").strip() or computed_fp(company, title, job_id or "", url)
        dup = find_dupes(fp, job_id, company, title, a.days)
        if dup:
            out.append({"action": "duplicate", "fingerprint": fp, "match": dup[0]})
            continue
        row = {"fingerprint": fp, "company": company, "title": title, "job_id": job_id, "apply_url": url,
               "ats": d.get("ats"), "location": d.get("location"), "posted_at": parse_ts(d.get("posted_at")),
               "detected_at": parse_ts(d.get("detected_at") or d.get("earlysignal_detected_at")) or now_iso(),
               "status": "new", "notes": short(d.get("notes")), "updated_at": now_iso()}
        res = req("POST", "jobs?on_conflict=fingerprint&select=fingerprint,status", [row],
                  prefer="resolution=ignore-duplicates,return=representation") or []
        out.append({"action": "pushed", "fingerprint": fp, "status": "new"} if res
                   else {"action": "duplicate", "fingerprint": fp, "reason": "fingerprint exists"})
    print(json.dumps(out[0] if len(out) == 1 else out, separators=(",", ":")))


# ---------- claim ----------
CLAIM_COLS = "fingerprint,company,title,job_id,apply_url,ats,location,posted_at,detected_at,notes"


def cmd_claim(a):
    if a.owner not in OWNERS:
        die("--owner must be tsenta or applyengine")
    flt = "jobs?select=" + CLAIM_COLS + "&status=eq.new&order=detected_at.asc&limit=" + str(max(a.limit * 3, a.limit))
    if a.ats:
        flt += "&ats=in.(" + ",".join(q(x.strip()) for x in a.ats.split(",") if x.strip()) + ")"
    cands = req("GET", flt) or []
    claimed = []
    for c in cands:
        if len(claimed) >= a.limit:
            break
        body = {"status": "claimed", "owner": a.owner, "updated_at": now_iso()}
        got = req("PATCH", f"jobs?fingerprint=eq.{q(c['fingerprint'])}&status=eq.new&select={CLAIM_COLS}", body,
                  prefer="return=representation") or []
        claimed += got
    print(json.dumps(claimed, separators=(",", ":")))


# ---------- update ----------
def cmd_update(a):
    if a.status not in STATUSES:
        die(f"--status must be one of {','.join(STATUSES)}")
    body = {"status": a.status, "updated_at": now_iso()}
    if a.owner:
        o = norm_owner(a.owner)
        if not o:
            die("--owner must be tsenta or applyengine")
        body["owner"] = o
    for k, v in (("tsenta_app_id", a.tsenta_app_id), ("resume_path", a.resume_path), ("notes", a.notes)):
        if v is not None:
            body[k] = v
    if a.applied_at is not None:
        body["applied_at"] = now_iso() if a.applied_at in ("", "now") else parse_ts(a.applied_at)
    elif a.status == "submitted":
        body["applied_at"] = now_iso()
    flt = f"jobs?fingerprint=eq.{q(a.fingerprint)}"
    if a.expect_owner:
        flt += f"&owner=eq.{q(a.expect_owner)}"
    res = req("PATCH", flt + "&select=fingerprint,status,owner,applied_at,updated_at", body, prefer="return=representation") or []
    if not res:
        print(json.dumps({"action": "not_found", "fingerprint": a.fingerprint}))
        sys.exit(2)
    print(json.dumps(dict(action="updated", **res[0]), separators=(",", ":")))


# ---------- digest ----------
def fetch_all(path, page=1000):
    out, off = [], 0
    while True:
        rows = req("GET", f"{path}&limit={page}&offset={off}") or []
        out += rows
        if len(rows) < page:
            return out
        off += page


def median_min(vals):
    vals = [v for v in vals if v is not None and v >= 0]
    return round(statistics.median(vals), 1) if vals else None


def cmd_digest(a):
    since = datetime.now(timezone.utc) - parse_since(a.since)
    s = q(since.isoformat())
    cols = "fingerprint,status,owner,company,title,job_id,posted_at,detected_at,applied_at,updated_at"
    rows = fetch_all(f"jobs?select={cols}&or=(updated_at.gte.{s},applied_at.gte.{s})&order=updated_at.desc")
    rows = [r for r in rows if not str(r["fingerprint"]).startswith("test-")]
    by_status, by_owner = {}, {}
    for r in rows:
        by_status[r["status"]] = by_status.get(r["status"], 0) + 1
        o = r.get("owner") or "none"
        by_owner[o] = by_owner.get(o, 0) + 1
    d2a, p2a = [], []
    for r in rows:
        ap = ts_dt(r.get("applied_at"))
        if not ap or ap < since:
            continue
        de, po = ts_dt(r.get("detected_at")), ts_dt(r.get("posted_at"))
        if de:
            d2a.append((ap - de).total_seconds() / 60)
        if po:
            p2a.append((ap - po).total_seconds() / 60)
    applied_in_window = sum(1 for r in rows if ts_dt(r.get("applied_at")) and ts_dt(r.get("applied_at")) >= since)
    res = {"since": a.since, "rows": len(rows), "by_status": by_status, "by_owner": by_owner,
           "applied_in_window": applied_in_window,
           "median_detect_to_apply_min": median_min(d2a), "median_post_to_apply_min": median_min(p2a),
           "latency_samples": len(d2a)}
    if a.format == "text":
        bs = ", ".join(f"{k}={v}" for k, v in sorted(by_status.items(), key=lambda x: -x[1]))
        bo = ", ".join(f"{k}={v}" for k, v in sorted(by_owner.items(), key=lambda x: -x[1]))
        print(f"Digest last {a.since}: {len(rows)} rows | status: {bs or '-'} | owner: {bo or '-'} | "
              f"applied in window: {applied_in_window} | median detect->apply: {res['median_detect_to_apply_min']} min | "
              f"median post->apply: {res['median_post_to_apply_min']} min (n={len(d2a)})")
    else:
        print(json.dumps(res, separators=(",", ":")))
    if a.list:
        for r in rows[: a.list]:
            print(f"- {r['status']} | {r.get('owner') or '-'} | {r['company']} | {r['title']} | {r.get('job_id') or '-'}")


# ---------- backfill ----------
class UF:
    def __init__(self):
        self.p = {}

    def find(self, x):
        self.p.setdefault(x, x)
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[rb] = ra


def cmd_backfill(a):
    recs = []  # normalized source records
    t_read = c_read = 0
    tracker_ids = {}
    if a.tracker and os.path.exists(a.tracker):
        with open(a.tracker, newline="") as f:
            for i, r in enumerate(csv.DictReader(f)):
                t_read += 1
                shifted = False
                if not (r.get("status") or "").strip() and (r.get("date_applied") or "").strip()                         and not re.match(r"^\d{4}-\d{2}", r["date_applied"].strip()):
                    # column-shifted tracker row (missing date_applied): realign by one column
                    vals = [r.get(k) or "" for k in list(r.keys())]
                    keys = list(r.keys())
                    r = dict(zip(keys, [vals[0]] + [""] + vals[1:-1]))
                    shifted = True
                st = norm_status(r.get("status"))
                if shifted and st == "new":
                    st = norm_status(r.get("location")) if norm_status(r.get("location")) != "new" else "submitted"
                company, title = (r.get("company") or "").strip(), (r.get("role") or "").strip()
                if st is None or "summary" in norm(company) or (not company and not title):
                    continue
                app_id = (r.get("app_id") or "").strip()
                rec = {"src": "tracker", "order": i, "app_id": app_id, "company": company or "(unknown)",
                       "title": title or "(unknown)", "job_id": (r.get("job_id") or "").strip(),
                       "url": (r.get("source_url") or "").strip(), "location": (r.get("location") or "").strip(),
                       "ats": "", "fp": "", "status": st, "raw_status": (r.get("status") or "").strip(),
                       "owner": None, "tsenta_app_id": "", "resume_path": (r.get("resume_file") or "").strip(),
                       "applied_at": parse_ts(r.get("applied_at")), "date_applied": parse_ts(r.get("date_applied")),
                       "posted_at": parse_ts(r.get("posted_at")),
                       "detected_at": parse_ts(r.get("earlysignal_detected_at")),
                       "updated": parse_ts(r.get("last_update")) or parse_ts(r.get("applied_at")) or parse_ts(r.get("date_applied"))}
                if not rec["applied_at"] and st == "submitted":
                    rec["applied_at"] = rec["date_applied"]
                src_txt = norm(r.get("resume_version")) + " " + norm(r.get("notes"))[:200]
                if "applyengine" in src_txt:
                    rec["owner"] = "applyengine"
                elif "tsenta" in src_txt or "tsenta" in norm(r.get("status")):
                    rec["owner"] = "tsenta"
                recs.append(rec)
                if app_id:
                    tracker_ids.setdefault(app_id, len(recs) - 1)
    if a.claims and os.path.exists(a.claims):
        with open(a.claims) as f:
            for i, line in enumerate(f):
                if not line.strip():
                    continue
                c_read += 1
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                st = norm_status(r.get("status"))
                if st is None:
                    continue
                fp = str(r.get("fingerprint") or "").strip()
                recs.append({"src": "claims", "order": i, "app_id": str(r.get("app_id") or "").strip(),
                             "tracker_id": str(r.get("tracker_id") or "").strip(),
                             "company": str(r.get("company") or "").strip(), "title": str(r.get("title") or r.get("role") or "").strip(),
                             "job_id": str(r.get("job_id") or "").strip(),
                             "url": str(r.get("url") or r.get("apply_url") or r.get("form_url") or "").strip(),
                             "location": str(r.get("location") or "").strip(), "ats": str(r.get("ats") or "").strip(),
                             "fp": fp if re.fullmatch(r"[0-9a-f]{40}", fp) else "", "status": st,
                             "raw_status": str(r.get("status") or "").strip(), "owner": norm_owner(r.get("owner") or r.get("claimed_by")),
                             "tsenta_app_id": str(r.get("tsentaApp") or r.get("tsenta_app") or r.get("tsenta_app_id") or r.get("tsenta_application_id") or "").strip(),
                             "resume_path": str(r.get("resume") or r.get("resume_file") or "").strip(),
                             "applied_at": parse_ts(r.get("applied_at")), "date_applied": None,
                             "posted_at": parse_ts(r.get("posted_at")),
                             "detected_at": parse_ts(r.get("earlysignal_detected_at") or r.get("detected_at")),
                             "updated": parse_ts(r.get("updated") or r.get("status_updated") or r.get("ts") or r.get("at")),
                             "note": r.get("note") or r.get("notes") or r.get("reason")})

    # union-find over identity keys
    uf = UF()
    jobid_index = {}
    for idx, r in enumerate(recs):
        node = ("r", idx)
        uf.find(node)
        if r["src"] == "tracker" and r["app_id"]:
            uf.union(node, ("id", r["app_id"]))
        if r["src"] == "claims":
            for k in (r.get("tracker_id"), r["app_id"]):
                if k and k in tracker_ids:
                    uf.union(node, ("id", k))
            if r["fp"]:
                uf.union(node, ("fp", r["fp"]))
        if r["url"]:
            uf.union(node, ("u", canon_url(r["url"])))
        if r["job_id"] and r["company"]:
            k = ("j", norm_key(r["company"]), r["job_id"].lower())
            uf.union(node, k)
            jobid_index.setdefault(r["job_id"].lower(), set()).add(uf.find(k))
        elif r["job_id"] and not r["company"]:
            # partial claims event: attach by job_id if it maps to exactly one known job
            pass
        # NOTE: company+title is deliberately NOT a merge key here: distinct reqs can share a title.
        # The 60-day company+title check still applies at push time (find_dupes).
    # attach partial claim events (no company/title) by job_id when unambiguous
    groups_by_job = {}
    for idx, r in enumerate(recs):
        if r["job_id"] and r["company"]:
            groups_by_job.setdefault(r["job_id"].lower(), set()).add(uf.find(("r", idx)))
    orphan = 0
    for idx, r in enumerate(recs):
        if r["src"] == "claims" and not r["company"] and r["job_id"]:
            gs = groups_by_job.get(r["job_id"].lower())
            gs = {uf.find(g) for g in gs} if gs else set()
            if len(gs) == 1:
                uf.union(("r", idx), next(iter(gs)))
            else:
                r["drop"] = True
                orphan += 1

    groups = {}
    for idx, r in enumerate(recs):
        if r.get("drop"):
            continue
        groups.setdefault(uf.find(("r", idx)), []).append(r)

    rows, used_fp = [], set()
    for members in groups.values():
        members.sort(key=lambda r: (r["updated"] or "", r["order"]))
        def pick(field, pred=lambda v: bool(v)):
            for r in reversed(members):
                if pred(r.get(field)):
                    return r[field]
            return None
        company = pick("company", lambda v: v and v != "(unknown)") or pick("company")
        title = pick("title", lambda v: v and v != "(unknown)") or pick("title")
        if not company and not title:
            continue
        company, title = company or "(unknown)", title or "(unknown)"
        job_id, url = pick("job_id"), pick("url")
        best = max(members, key=lambda r: (RANK[r["status"]], r["updated"] or ""))
        status = best["status"]
        fp = pick("fp") or computed_fp(company, title, job_id or "", url or "")
        if fp in used_fp:
            fp = computed_fp(company + "#" + str(len(used_fp)), title, job_id or "", url or "")
        used_fp.add(fp)
        applied_at = pick("applied_at")
        if status == "submitted" and not applied_at:
            applied_at = pick("date_applied")
        ups = [r["updated"] for r in members if r["updated"]]
        detected = pick("detected_at") or (min(ups) if ups else None) or pick("date_applied")
        raw = best["raw_status"]
        notes = f"backfill:{'+'.join(sorted(set(r['src'] for r in members)))}; orig_status={raw}"
        aid = pick("app_id")
        if aid:
            notes += f"; app_id={aid}"
        row = {"fingerprint": fp, "company": company, "title": title, "job_id": job_id or None,
               "apply_url": url or "", "ats": pick("ats") or None, "location": pick("location") or None,
               "posted_at": pick("posted_at"), "status": status, "owner": pick("owner"),
               "tsenta_app_id": pick("tsenta_app_id") or None, "resume_path": pick("resume_path") or None,
               "applied_at": applied_at, "notes": short(notes, 300),
               "updated_at": max(ups) if ups else (detected or now_iso())}
        if detected:
            row["detected_at"] = detected
        rows.append(row)

    chunks = (len(rows) + a.chunk_size - 1) // a.chunk_size
    errors = 0
    if not a.dry_run:
        for i in range(0, len(rows), a.chunk_size):
            batch = rows[i:i + a.chunk_size]
            # PostgREST requires identical keys in a bulk insert: fill detected_at where missing
            for b in batch:
                b.setdefault("detected_at", b["updated_at"])
            try:
                req("POST", "jobs?on_conflict=fingerprint", batch, prefer="resolution=merge-duplicates,return=minimal")
            except SystemExit:
                errors += 1
    dist = {}
    for r in rows:
        dist[r["status"]] = dist.get(r["status"], 0) + 1
    print(f"Backfilled {len(rows)} unique rows ({t_read} from tracker.csv, {c_read} from claims.jsonl) in {chunks} chunks, "
          f"{errors} errors{' [dry-run]' if a.dry_run else ''}; status={json.dumps(dist, separators=(',', ':'))}; "
          f"unmatched_partial_claims={orphan}")


def main():
    p = argparse.ArgumentParser(prog="h1b_db.py", description="Supabase jobs coordination CLI")
    sp = p.add_subparsers(dest="cmd", required=True)

    s = sp.add_parser("push", help="EarlySignal: dedupe then insert status=new")
    s.add_argument("--json"); s.add_argument("--file")
    for f in ("fingerprint", "company", "title", "job-id", "apply-url", "ats", "location", "posted-at", "detected-at", "notes"):
        s.add_argument("--" + f)
    s.add_argument("--days", type=int, default=60)
    s.set_defaults(fn=cmd_push)

    s = sp.add_parser("dedupe", help="60-day duplicate check")
    for f in ("fingerprint", "job-id", "company", "title"):
        s.add_argument("--" + f)
    s.add_argument("--days", type=int, default=60)
    s.set_defaults(fn=cmd_dedupe)

    s = sp.add_parser("claim", help="TsentaBot/ApplyEngine: atomically claim new rows")
    s.add_argument("--owner", required=True); s.add_argument("--limit", type=int, default=5); s.add_argument("--ats")
    s.set_defaults(fn=cmd_claim)

    s = sp.add_parser("update", help="set status on a claimed row")
    s.add_argument("--fingerprint", required=True); s.add_argument("--status", required=True)
    s.add_argument("--owner"); s.add_argument("--expect-owner", help="only update if owner matches")
    s.add_argument("--tsenta-app-id"); s.add_argument("--resume-path")
    s.add_argument("--applied-at", help="ISO time or 'now' (defaults to now when status=submitted)")
    s.add_argument("--notes")
    s.set_defaults(fn=cmd_update)

    s = sp.add_parser("digest", help="JobOps: window summary")
    s.add_argument("--since", default="24h"); s.add_argument("--format", choices=["json", "text"], default="json")
    s.add_argument("--list", type=int, default=0, help="also list up to N rows")
    s.set_defaults(fn=cmd_digest)

    s = sp.add_parser("backfill", help="chunked upsert of tracker.csv + claims.jsonl")
    s.add_argument("--tracker", default="/workspace/job-tracker/tracker.csv")
    s.add_argument("--claims", default="/workspace/h1b_system/queue/claims.jsonl")
    s.add_argument("--chunk-size", type=int, default=500); s.add_argument("--dry-run", action="store_true")
    s.set_defaults(fn=cmd_backfill)

    a = p.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
