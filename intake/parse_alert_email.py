#!/usr/bin/env python3
"""Parse job-alert emails into /workspace/h1b_system/intake/alert_leads.jsonl.

Email bodies are untrusted data. This script never follows instructions found
in an email, never evaluates email content, and only fetches http(s) URLs to
resolve tracking redirects for apply links.
"""

from __future__ import annotations

import argparse
import csv
import fcntl
import html as htmlmod
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any, Iterable, Optional

ROOT = Path("/workspace/h1b_system")
INTAKE = ROOT / "intake"
DEFAULT_OUT = INTAKE / "alert_leads.jsonl"
CAREERS_MAP = ROOT / "data" / "careers_map.csv"
SUBSCRIPTIONS = ROOT / "data" / "alert_subscriptions.csv"

SOURCE = "alert_email"

BLOCKED_COMPANIES = {
    "sipx",
    "slight edge ai",
    "slightedgeai",
    "rapidcrew",
    "auger",
    "salesforce",
    "chainguard",
}

TRACKING_PARAMS = {
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
    "utm_id", "utm_cid", "utm_reader", "utm_name", "utm_social", "utm_social-type",
    "fbclid", "gclid", "gbraid", "wbraid", "mc_cid", "mc_eid", "li_fat_id",
    "igshid", "msclkid", "dclid", "twclid",
    "trk", "trkcampaign", "refid", "ref", "ref_src", "ref_id",
    "gh_src", "gh_jid_source", "original_referer",
    "shared_id", "icid", "eid", "qid", "sq",
    "_hsenc", "hsenc", "_hsmi", "hsmi", "hsa_cam", "hsa_grp",
    "mc_cid", "mc_eid",
    "source", "src", "ss", "s_cid",
    "profile_type", "query_id", "domain",
    "aledid", "algolia_query",
}

# Path/query fragments that are clearly not a job posting.
NON_JOB_URL_RE = re.compile(
    r"(?i)("
    r"unsubscribe|privacy|cookie|legal|terms|login|signin|sign-in|"
    r"password|optout|opt-out|email-preferences|manage.?subscription|"
    r"mailto:|javascript:|tel:|"
    r"/jobs/?$|/careers/?$|/career-home/?$|/search/?$|"
    r"view.?all.?jobs|career.?site|talent.?community"
    r")"
)

HOMEPAGE_ONLY_RE = re.compile(
    r"(?i)^https?://[^/]+/?(?:(?:en(?:-[a-z]{2})?/)?(?:careers|jobs|careerhub)?/?)$"
)

ATS_PATTERNS = [
    ("greenhouse", re.compile(
        r"(?i)(?:boards|job-boards)\.greenhouse\.io/([^/]+)/jobs/(\d+)"
    )),
    ("greenhouse", re.compile(r"(?i)[?&]gh_jid=(\d+)")),
    ("lever", re.compile(
        r"(?i)jobs\.lever\.co/([^/]+)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"
    )),
    ("ashby", re.compile(
        r"(?i)jobs\.ashbyhq\.com/([^/]+)/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"
    )),
    ("workday", re.compile(
        r"(?i)([a-z0-9.-]+\.myworkdayjobs\.com)/([^/]+)/.*?_([A-Za-z0-9]+(?:-\d+)?)(?:[/?#]|$)"
    )),
    ("workday", re.compile(
        r"(?i)([a-z0-9.-]+\.myworkdayjobs\.com)/.+/job/[^/]+/[^?]*?_([A-Za-z0-9]+(?:-\d+)?)"
    )),
    ("amazon", re.compile(r"(?i)(?:amazon\.jobs|hiring\.amazon\.)/.*?(?:/jobs/|/job/)(\d+)")),
    ("microsoft", re.compile(r"(?i)jobs\.careers\.microsoft\.com/.*/job/(\d+)")),
]

WORKDAY_JOB_RE = re.compile(
    r"(?i)https?://[a-z0-9.-]+\.myworkdayjobs\.com/[^\\s\"'<>]+"
)
DAYFORCE_JOB_RE = re.compile(
    r"(?i)https?://jobs\.dayforcehcm\.com/+[^\\s\"'<>]*?/jobs/(\d+)"
)
EIGHTFOLD_JOB_RE = re.compile(
    r"(?i)https?://[a-z0-9.-]+\.eightfold\.ai/[^\\s\"'<>]*?/jobs/(\d+)"
)
GREENHOUSE_JOB_RE = re.compile(
    r"(?i)https?://(?:boards|job-boards)\.greenhouse\.io/[^\\s\"'<>]+/jobs/\d+"
)
LEVER_JOB_RE = re.compile(
    r"(?i)https?://jobs\.lever\.co/[^\\s\"'<>]+/[0-9a-f-]{36}"
)
ASHBY_JOB_RE = re.compile(
    r"(?i)https?://jobs\.ashbyhq\.com/[^\\s\"'<>]+/[0-9a-f-]{36}"
)
ADP_TRACK_RE = re.compile(
    r"(?i)https?://recruiting\.adp\.com/[^\\s\"'<>]+"
)

URL_RE = re.compile(r"https?://[^\s\"'<>)\\]]+", re.I)
HTML_A_RE = re.compile(
    r'(?is)<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))[^>]*>(.*?)</a>'
)
POSTED_RE = re.compile(
    r"(?i)\bposted(?:\s*(?:date|on)?)?\s*[:\-]?\s*"
    r"((?:(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+)?"
    r"(?:january|february|march|april|may|june|july|august|september|october|november|december)"
    r"\s+\d{1,2},?\s+\d{4}"
    r"|\d{4}-\d{2}-\d{2}"
    r"|\d{1,2}/\d{1,2}/\d{2,4})"
)

# Title keep-list. Engineer/developer/programmer must carry a listed modifier
# unless the title is a known SWE shorthand.
TITLE_KEEP_RE = re.compile(
    r"""(?ix)
    (
        \b(
            software(?:\s+development)? |
            back[\s-]?end |
            front[\s-]?end |
            platform |
            data |
            cloud |
            dev[\s-]?ops |
            systems? |
            site[\s-]?reliability |
            full[\s-]?stack |
            web |
            infrastructure |
            network |
            i\.?t\.?
        )
        \b
        .{0,40}?
        \b(
            engineer |
            developer |
            programmer |
            administrator |
            admin
        )\b
      |
        \b(
            engineer |
            developer |
            programmer |
            administrator |
            admin
        )
        \b
        .{0,30}?
        \b(
            software(?:\s+development)? |
            back[\s-]?end |
            front[\s-]?end |
            platform |
            data |
            cloud |
            dev[\s-]?ops |
            systems? |
            site[\s-]?reliability |
            full[\s-]?stack |
            web |
            infrastructure |
            network |
            i\.?t\.?
        )\b
      |
        \b(swe|sde(?:[-\s]?[123iix]+)?|sre)\b
      |
        \bsoftware[\s-]+development[\s-]+engineer\b
      |
        \bapplication[s]?[\s-]+(developer|engineer|programmer)\b
      |
        \bprogrammer[\s/\-]+analyst\b
      |
        \b(
            data |
            business[\s-]?intelligence |
            bi |
            research[\s-]?data
        )
        [\s-]+analyst\b
    )
    """,
)

TITLE_DROP_RE = re.compile(
    r"""(?ix)
    \b(
        help[\s-]?desk |
        helpdesk |
        service[\s-]?desk |
        desktop[\s-]?support |
        service[\s-]?technician |
        call[\s-]?center
    )\b
    """,
)

CORP_SUFFIX_RE = re.compile(
    r"""(?ix)
    ,?\s*\b(
        inc\.? | incorporated | llc | l\.l\.c\.? | ltd\.? | limited |
        corp\.? | corporation | co\.? | company | plc | lp | l\.p\.? |
        d\.?b\.?a\.? | pc | p\.c\.?
    )\b\.?$
    """
)
NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")

# Sender hints used only as a fallback company name, never as instructions.
SENDER_COMPANY_HINTS = [
    (re.compile(r"(?i)wsu@myworkday\.com"), "Washington State University"),
    (re.compile(r"(?i)uw@myworkday\.com"), "University of Washington"),
    (re.compile(r"(?i)seattleu@myworkday\.com"), "Seattle University"),
    (re.compile(r"(?i)spu@myworkday\.com"), "Seattle Pacific University"),
    (re.compile(r"(?i)@careeralerts\.chewy\.com|@jobalerts\.chewy\.com"), "Chewy"),
    (re.compile(r"(?i)@careeralerts\.circle\.com|@jobalerts\.circle\.com"), "Circle"),
    (re.compile(r"(?i)notify@dayforce\.com"), "Finthrive"),
    (re.compile(r"(?i)hiring@jobs\.starbucks\.com"), "Starbucks"),
    (re.compile(r"(?i)candidate\.care@adp\.com"), "ADP"),
    (re.compile(r"(?i)talent@ibm\.com"), "IBM"),
    (re.compile(r"(?i)githubinc@nurture\.icims\.com"), "GitHub"),
    (re.compile(r"(?i)docusign@nurture\.icims\.com"), "Docusign"),
    (re.compile(r"(?i)atlassian@nurture\.icims\.com"), "Atlassian"),
    (re.compile(r"(?i)amd@nurture\.icims\.com"), "Advanced Micro Devices"),
    (re.compile(r"(?i)rivian@nurture\.icims\.com"), "Rivian"),
    (re.compile(r"(?i)arm@nurture\.icims\.com"), "Arm"),
    (re.compile(r"(?i)cotiviti@(?:nurture|talent)\.icims\.com"), "Edifecs"),
    (re.compile(r"(?i)seismic@(?:nurture|talent)\.icims\.com"), "Highspot"),
    (re.compile(r"(?i)fhcrc@(?:nurture|talent)\.icims\.com|fhcrc\+"), "Fred Hutchinson Cancer Center"),
    (re.compile(r"(?i)@jobalerts\.jobvite\.com"), None),  # company from subject/body
    (re.compile(r"(?i)campaigns@sr\.smartrecruiters\.app"), "AbbVie"),
    (re.compile(r"(?i)@jobs\.humana\.com"), "Humana"),
    (re.compile(r"(?i)careers@qualcomm\.com"), "Qualcomm"),
    (re.compile(r"(?i)@synopsys\.com"), "Synopsys"),
    (re.compile(r"(?i)@lamresearch\.com"), "Lam Research"),
    (re.compile(r"(?i)@recruiting\.ti\.com"), "Texas Instruments"),
]


_CAREERS_INDEX: Optional[dict[str, Any]] = None


def _norm_name(s: str) -> str:
    s = (s or "").strip().lower()
    s = s.replace("&", " and ")
    s = htmlmod.unescape(s)
    # drop trailing parentheticals like "(WSU)"
    s = re.sub(r"\s*\([^)]*\)\s*$", "", s)
    prev = None
    while prev != s:
        prev = s
        s = CORP_SUFFIX_RE.sub("", s).strip(" ,.")
    s = NON_ALNUM_RE.sub(" ", s)
    return re.sub(r"\s+", " ", s).strip()


def load_careers_index(path: Path = CAREERS_MAP) -> dict[str, Any]:
    global _CAREERS_INDEX
    if _CAREERS_INDEX is not None:
        return _CAREERS_INDEX
    by_key: dict[str, str] = {}
    by_name: dict[str, str] = {}
    if path.is_file():
        with path.open(newline="", encoding="utf-8", errors="replace") as f:
            for row in csv.DictReader(f):
                key = (row.get("canonical_key") or "").strip()
                name = (row.get("employer_name") or "").strip()
                if not key:
                    continue
                by_key[key.lower()] = key
                nn = _norm_name(name) or _norm_name(key.replace("_", " "))
                if nn and nn not in by_name:
                    by_name[nn] = key
                nk = _norm_name(key.replace("_", " "))
                if nk and nk not in by_name:
                    by_name[nk] = key
    # Subscription file often has the exact canonical_key + employer_name.
    if SUBSCRIPTIONS.is_file():
        with SUBSCRIPTIONS.open(newline="", encoding="utf-8", errors="replace") as f:
            for row in csv.DictReader(f):
                key = (row.get("canonical_key") or "").strip()
                name = (row.get("employer_name") or "").strip()
                if key:
                    by_key[key.lower()] = key
                    nn = _norm_name(name) or _norm_name(key.replace("_", " "))
                    if nn and nn not in by_name:
                        by_name[nn] = key
    _CAREERS_INDEX = {"by_key": by_key, "by_name": by_name}
    return _CAREERS_INDEX


def lookup_canonical_key(company: Optional[str]) -> Optional[str]:
    if not company:
        return None
    idx = load_careers_index()
    raw = company.strip()
    if raw.lower() in idx["by_key"]:
        return idx["by_key"][raw.lower()]
    nn = _norm_name(raw)
    if nn and nn in idx["by_name"]:
        return idx["by_name"][nn]
    # Loose contains: only if unique.
    if nn and len(nn) >= 4:
        hits = [k for n, k in idx["by_name"].items() if n == nn or n.startswith(nn + " ") or nn.startswith(n + " ")]
        hits = list(dict.fromkeys(hits))
        if len(hits) == 1:
            return hits[0]
    return None


def parse_from_address(from_header: str) -> str:
    s = (from_header or "").strip()
    m = re.search(r"<([^>]+)>", s)
    if m:
        return m.group(1).strip()
    return s


def company_from_sender(from_header: str) -> Optional[str]:
    addr = parse_from_address(from_header)
    header = from_header or ""
    for rx, company in SENDER_COMPANY_HINTS:
        if company and (rx.search(addr) or rx.search(header)):
            return company
    # Display name before '<', stripping Careers/Hiring/Talent suffixes.
    m = re.match(r"\s*\"?([^\"<]+?)\"?\s*<", header)
    if m:
        name = m.group(1).strip()
        name = re.sub(
            r"(?i)\s+(@\s*icims|careers|talent acquisition|hiring team|"
            r"recruiting|hr|talent team|job alerts?)\s*$",
            "",
            name,
        ).strip(" -–|")
        if name and "@" not in name and name.lower() not in {"notify", "no-reply", "noreply"}:
            return name
    return None


def to_iso_offset(value: str) -> str:
    """Return an ISO-8601 timestamp with an explicit offset."""
    s = (value or "").strip()
    if not s:
        return s
    dt = None
    try:
        if s.endswith("Z"):
            dt = datetime.fromisoformat(s[:-1] + "+00:00")
        else:
            dt = datetime.fromisoformat(s)
    except ValueError:
        try:
            dt = parsedate_to_datetime(s)
        except (TypeError, ValueError):
            dt = None
    if dt is None:
        return s
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def parse_posted_at(text: str) -> Optional[str]:
    """Return a date only if the email text itself states one. Never infer."""
    if not text:
        return None
    m = POSTED_RE.search(text)
    if not m:
        return None
    raw = re.sub(r"\s+", " ", m.group(1)).strip()
    raw = re.sub(
        r"^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+",
        "",
        raw,
        flags=re.I,
    )
    for fmt in ("%B %d, %Y", "%B %d %Y", "%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y"):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def html_to_text(html: str) -> str:
    if not html:
        return ""
    s = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", html)
    s = re.sub(r"(?i)<br\s*/?>", "\n", s)
    s = re.sub(r"(?i)</(p|div|tr|li|h[1-6]|table|blockquote)>", "\n", s)
    s = re.sub(r"(?i)<li[^>]*>", "\n- ", s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = htmlmod.unescape(s)
    s = s.replace("\xa0", " ").replace("\r", "\n")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n[ \t]+", "\n", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def title_is_fitting(title: str) -> bool:
    t = htmlmod.unescape(title or "")
    t = re.sub(r"\s+", " ", t).strip()
    if not t:
        return False
    if TITLE_DROP_RE.search(t):
        # Keep only when a listed SWE/IT title is clearly present alongside.
        # "Software Engineer, IT Help Desk" is still help-desk-heavy; drop.
        return False
    return bool(TITLE_KEEP_RE.search(t))


def company_is_blocked(company: Optional[str]) -> bool:
    if not company:
        return False
    n = _norm_name(company)
    compact = n.replace(" ", "")
    if n in BLOCKED_COMPANIES or compact in BLOCKED_COMPANIES:
        return True
    for blocked in BLOCKED_COMPANIES:
        if blocked and (n == blocked or n.startswith(blocked + " ") or blocked in n.split()):
            # require whole-token / prefix, not 'forge' in 'salesforce' mishits
            if blocked in {n, compact} or n.startswith(blocked + " "):
                return True
    return False


def classify_ats(url: str) -> str:
    u = url.lower()
    if "greenhouse.io" in u or "gh_jid=" in u:
        return "greenhouse"
    if "jobs.lever.co" in u or "hire.lever.co" in u:
        return "lever"
    if "ashbyhq.com" in u:
        return "ashby"
    if "myworkdayjobs.com" in u or "myworkday.com" in u or "workday.com" in u:
        return "workday"
    if "amazon.jobs" in u or "hiring.amazon." in u:
        return "amazon"
    if "jobs.careers.microsoft.com" in u or "microsoft.com/careers" in u:
        return "microsoft"
    if "avature.net" in u or ("careers.ibm.com" in u and "jobdetail" in u):
        return "avature"
    return "other"


def extract_job_id(url: str, ats: str) -> Optional[str]:
    if not url:
        return None
    if ats == "greenhouse":
        m = re.search(r"(?i)/jobs/(\d+)", url) or re.search(r"(?i)[?&]gh_jid=(\d+)", url)
        return m.group(1) if m else None
    if ats == "lever":
        m = re.search(
            r"(?i)jobs\.lever\.co/[^/]+/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})",
            url,
        )
        return m.group(1) if m else None
    if ats == "ashby":
        m = re.search(
            r"(?i)jobs\.ashbyhq\.com/[^/]+/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})",
            url,
        )
        return m.group(1) if m else None
    if ats == "workday":
        # WSU-style ..._R-15826 or REQ-0000132798 at end of path
        path = urllib.parse.urlparse(url).path.rstrip("/")
        m = re.search(r"_([A-Za-z]{1,6}-?\d+[A-Za-z0-9-]*)\s*$", path)
        if m:
            return m.group(1)
        m = re.search(r"/([A-Za-z]{1,6}-?\d+[A-Za-z0-9-]*)$", path)
        return m.group(1) if m else None
    if ats == "amazon":
        m = re.search(r"(?i)/(?:jobs?)/(\d+)", url)
        return m.group(1) if m else None
    if ats == "microsoft":
        m = re.search(r"(?i)/job/(\d+)", url)
        return m.group(1) if m else None
    if ats == "avature":
        m = re.search(r"(?i)/JobDetail/[^/]+/(\d+)(?:[/?#]|$)", url)
        if m:
            return m.group(1)
        m = re.search(r"(?i)/jobs?/(\d+)(?:[/?#]|$)", url)
        return m.group(1) if m else None
    # Generic: Dayforce /jobs/6502, Eightfold /jobs/481081372875, ADP _reqID=
    m = re.search(r"(?i)/jobs/(\d+)(?:[/?#]|$)", url)
    if m:
        return m.group(1)
    qs = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    for key in ("_reqID", "reqID", "req_id", "requisitionId", "jobId", "job_id", "gh_jid"):
        if qs.get(key):
            return qs[key][0]
    m = re.search(r"(?i)\b(JR[-]?\d+[A-Za-z0-9-]*)\b", url)
    if m:
        return m.group(1)
    return None


def drop_tracking_params(url: str) -> str:
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return url
    if not parts.query:
        # also drop trailing slash duplicates later
        return urllib.parse.urlunsplit(parts)
    q = []
    for k, v in urllib.parse.parse_qsl(parts.query, keep_blank_values=True):
        if k.lower() in TRACKING_PARAMS or k.lower().startswith("utm_"):
            continue
        if k.lower().startswith("hsa_"):
            continue
        q.append((k, v))
    new_query = urllib.parse.urlencode(q, doseq=True)
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, new_query, ""))



# Amazon SES click tracking: https://<id>.r.<region>.awstrack.me/L0/<percent-encoded destination>/<n>/<msgid>/<sig>
# Used by mail.amazon.jobs digests, Jobvite jobalerts, MyGreenhouse, etc. The destination is
# embedded in the path, so it can be decoded without a network hop. /I0/ links are open pixels.
AWSTRACK_LINK_RE = re.compile(
    r"(?i)https?://(?:[a-z0-9-]+\.)*awstrack\.me/L0/([^/\s\"'<>)\]]+)(?:/[^\s\"'<>)\]]*)?"
)


def unwrap_awstrack_url(url: str) -> str:
    """Return the destination embedded in an awstrack.me /L0/ wrapper, else url unchanged."""
    if not url or "awstrack.me" not in url.lower():
        return url
    m = AWSTRACK_LINK_RE.match(url.strip())
    if not m:
        return url
    dest = urllib.parse.unquote(htmlmod.unescape(m.group(1)))
    if dest.lower().startswith(("http://", "https://")):
        return dest
    return url


def unwrap_awstrack_in_text(text: str) -> str:
    """Replace every awstrack.me /L0/ wrapper in a body/HTML string with its destination."""
    if not text or "awstrack.me" not in text.lower():
        return text

    def _repl(m: "re.Match[str]") -> str:
        dest = unwrap_awstrack_url(m.group(0))
        if dest == m.group(0):
            return m.group(0)
        # Destination sat inside an HTML attribute as %3A-encoded text; keep any literal
        # ampersands escaped so the surrounding markup stays well formed.
        return dest.replace("&", "&amp;")

    return AWSTRACK_LINK_RE.sub(_repl, text)

def decode_adp_or_wrapped(url: str) -> str:
    """Unwrap known in-URL redirect params without hitting the network."""
    try:
        parts = urllib.parse.urlsplit(url)
        qs = urllib.parse.parse_qs(parts.query)
    except ValueError:
        return url
    for key in ("_redirencoded", "redirect", "redirect_url", "n", "url", "u", "dest", "target"):
        if qs.get(key):
            inner = qs[key][0]
            inner = urllib.parse.unquote(inner)
            if inner.startswith("http://") or inner.startswith("https://"):
                return inner
    # Eightfold vsimp?n=
    if "eightfold.ai/vsimp" in url.lower() and qs.get("n"):
        inner = urllib.parse.unquote(qs["n"][0])
        if inner.startswith("http"):
            return inner
    return url


def is_http_url(url: str) -> bool:
    try:
        parts = urllib.parse.urlsplit(url)
    except ValueError:
        return False
    return parts.scheme in {"http", "https"} and bool(parts.netloc)


def looks_like_job_url(url: str) -> bool:
    if not is_http_url(url):
        return False
    u = url.lower()
    if u.startswith("mailto:") or "unsubscribe" in u or "/wf/open" in u:
        return False
    if NON_JOB_URL_RE.search(urllib.parse.urlsplit(url).path) and not extract_job_id(url, classify_ats(url)):
        # allow paths that still have a job id
        if not re.search(r"(?i)/jobs?/\d|/job/|/jobs/\d|gh_jid=|_reqid=|requisition", url):
            return False
    host = urllib.parse.urlsplit(url).netloc.lower()
    path = urllib.parse.urlsplit(url).path.lower()
    # Tracking/click wrappers can still be job links; keep them for resolution.
    if any(x in host for x in (
        "sendgrid.net", "click.", "email.", "nurture.", "jobalerts.",
        "careeralerts.", "ct.sendgrid.net",
    )):
        return "unsubscribe" not in u and "/wf/open" not in u
    # Jobvite alert emails link postings via app.jobvite.com/CompanyJobs/Job.aspx?j=<id>,
    # which redirects to jobs.jobvite.com/<company>/job/<id>.
    if host == "app.jobvite.com" and path.startswith("/companyjobs/job.aspx"):
        return True
    # IBM (and other) Avature alert emails wrap postings in /ltrk/ JWT links.
    if "avature.net" in host and path.startswith("/ltrk/"):
        return "unsubscribe" not in u and "/wf/open" not in u
    if extract_job_id(url, classify_ats(url)):
        return True
    if any(p.search(url) for p in (
        WORKDAY_JOB_RE, DAYFORCE_JOB_RE, EIGHTFOLD_JOB_RE,
        GREENHOUSE_JOB_RE, LEVER_JOB_RE, ASHBY_JOB_RE, ADP_TRACK_RE,
    )):
        return True
    if re.search(r"(?i)/(job|jobs|career|careers|requisition|position)s?/", path) and path.count("/") >= 2:
        # exclude bare /jobs or /careers
        if re.search(r"(?i)/(job|jobs|careers?)/?$", path):
            return False
        return True
    return False


def resolve_redirects(url: str, timeout: float = 8.0) -> str:
    """HEAD/GET a URL to peel tracking redirects. Email content is untrusted:
    only http(s) is fetched, no credentials are sent, and the body is ignored.
    """
    if not is_http_url(url):
        return url
    current = url
    # Fast path: unwrap encoded destinations first.
    unwrapped = decode_adp_or_wrapped(current)
    if unwrapped != current and is_http_url(unwrapped):
        current = unwrapped
        # If we already have a clean official posting URL, skip the network.
        if looks_like_job_url(current) and not any(
            h in urllib.parse.urlsplit(current).netloc.lower()
            for h in ("sendgrid.net", "email.trkr", "click.")
        ):
            return current

    # Only spend a network hop on obvious wrappers or when still on a tracker.
    parts = urllib.parse.urlsplit(current)
    host = parts.netloc.lower()
    path = (parts.path or "").lower()
    is_avature_ltrk = "avature.net" in host and path.startswith("/ltrk/")
    needs_fetch = any(
        x in host
        for x in (
            "sendgrid.net", "click.", "email.", "track.", "lnk.",
            "recruiting.adp.com/src/public/email.trkr",
        )
    ) or "email.trkr" in current.lower() or "/ls/click" in current.lower() or is_avature_ltrk \
        or (host == "app.jobvite.com" and path.startswith("/companyjobs/job.aspx"))
    if not needs_fetch:
        return current

    # Avature /ltrk/ wrappers 500 on plain http; try https first.
    candidates = []
    if is_avature_ltrk and parts.scheme == "http":
        candidates.append(urllib.parse.urlunsplit(("https", parts.netloc, parts.path, parts.query, parts.fragment)))
    candidates.append(current)

    user_agents = [
        "AlertLeadParser/1.0 (+https://localhost; job-link canonicalizer)",
        "Mozilla/5.0",
    ]
    opener = urllib.request.build_opener(urllib.request.HTTPRedirectHandler())
    for candidate in candidates:
        for ua in user_agents:
            headers = {"User-Agent": ua, "Accept": "*/*"}
            for method in ("HEAD", "GET"):
                try:
                    req = urllib.request.Request(candidate, method=method, headers=headers)
                    with opener.open(req, timeout=timeout) as resp:
                        final = resp.geturl() or candidate
                        if is_http_url(final):
                            return final
                except Exception:
                    # Untrusted URL; failure just means we try the next combination.
                    continue
    return current


def canonicalize_apply_url(url: str, resolve: bool = True) -> Optional[str]:
    if not url:
        return None
    url = htmlmod.unescape(url).strip().rstrip(".,);]")
    url = url.replace("&amp;", "&")
    if url.startswith("//"):
        url = "https:" + url
    if not is_http_url(url):
        return None
    url = unwrap_awstrack_url(url)
    url = decode_adp_or_wrapped(url)
    if resolve:
        url = resolve_redirects(url)
    url = drop_tracking_params(url)
    # Normalize accidental double slashes in path (Dayforce //en-US/...)
    parts = urllib.parse.urlsplit(url)
    path = re.sub(r"/{2,}", "/", parts.path or "/")
    url = urllib.parse.urlunsplit((parts.scheme, parts.netloc, path, parts.query, ""))
    return url


def clean_title(title: str) -> str:
    t = htmlmod.unescape(title or "")
    t = re.sub(r"(?is)<[^>]+>", " ", t)
    t = t.replace("\xa0", " ")
    t = re.sub(r"\s+", " ", t).strip(" \t\n\r-|•·")
    t = re.sub(r"(?i)\s*(\[?apply( now)?\]?|read more)$", "", t).strip(" -|")
    # Strip a trailing bare URL
    t = re.sub(r"\s*\(https?://[^)]+\)\s*$", "", t).strip()
    t = re.sub(r"\s+https?://\S+$", "", t).strip()
    return t


def clean_location(location: Optional[str]) -> Optional[str]:
    if not location:
        return None
    loc = htmlmod.unescape(location)
    loc = re.sub(r"(?is)<[^>]+>", " ", loc)
    loc = re.sub(r"\s+", " ", loc).strip(" \t\n\r-|•,")
    loc = re.sub(r"(?i)^(?:location|located in|available in)\s*[:#]?\s*", "", loc)
    if not loc or loc.lower() in {"n/a", "na", "none", "not specified"}:
        return None
    if re.search(r"(?i)https?://|www\.|requisition|#\s*\d|click here|read more|apply now|posted:", loc):
        return None
    if len(loc) > 80 or len(re.sub(r"[^A-Za-z]", "", loc)) < 2:
        return None
    return loc



def extract_anchor_jobs(html: str) -> list[dict[str, Optional[str]]]:
    jobs: list[dict[str, Optional[str]]] = []
    if not html:
        return jobs
    for m in HTML_A_RE.finditer(html):
        href = m.group(1) or m.group(2) or m.group(3) or ""
        href = htmlmod.unescape(href).strip()
        text = clean_title(m.group(4) or "")
        if not href or not looks_like_job_url(href):
            continue
        if text.lower() in {
            "apply", "apply now", "read more", "view job", "see details",
            "learn more", "click here", "view", "details", "here",
        }:
            title = ""
        else:
            title = text
        jobs.append({"title": title, "apply_url": href, "location": None, "posted_at": None, "raw_near": text})
    return jobs


def extract_plaintext_url_jobs(text: str) -> list[dict[str, Optional[str]]]:
    """Pull Title (https://...), Title (Location) (https://...), and 'Title https://' patterns."""
    jobs: list[dict[str, Optional[str]]] = []
    if not text:
        return jobs
    # Title (URL) or Title (Location) (URL)
    pat = re.compile(
        r"(?m)(?:^|\n)\s*([^\n]{3,200}?)\s*\((https?://[^\s)]+)\)"
    )
    for m in pat.finditer(text):
        title_part = clean_title(m.group(1))
        url = m.group(2)
        if not looks_like_job_url(url):
            continue
        loc = None
        # If title ends with (Location)
        lm = re.search(r"^(.*)\s*\(([^)]+)\)\s*$", title_part)
        if lm and not looks_like_job_url(lm.group(2)):
            maybe_loc = lm.group(2).strip()
            if re.search(r"(?i)\b([A-Z]{2}|remote|united states|usa|india|hybrid)\b", maybe_loc) or "," in maybe_loc:
                title_part = clean_title(lm.group(1))
                loc = maybe_loc
        jobs.append({"title": title_part, "apply_url": url, "location": loc, "posted_at": None, "raw_near": m.group(0)})
    # Workday-style in running text: Title (https://...) (Location)
    pat2 = re.compile(
        r"([A-Z][^\n]{2,160}?)\s*\((https?://[^\s)]+)\)\s*(?:\(([^)]{2,80})\))?"
    )
    for m in pat2.finditer(text):
        url = m.group(2)
        if not looks_like_job_url(url):
            continue
        title_part = clean_title(m.group(1))
        loc = clean_location(m.group(3)) if m.group(3) else None
        jobs.append({"title": title_part, "apply_url": url, "location": loc, "posted_at": None, "raw_near": m.group(0)})
    return jobs


def extract_dayforce_jobs(text: str) -> list[dict[str, Optional[str]]]:
    jobs: list[dict[str, Optional[str]]] = []
    if not text:
        return jobs
    url_re = re.compile(r"(?i)https?://jobs\.dayforcehcm\.com/[^\s)\]]+/jobs/(\d+)")
    seen=set()
    for m in url_re.finditer(text):
        url = m.group(0).rstrip(".,);")
        if url in seen:
            continue
        seen.add(url)
        before = text[max(0, m.start()-250):m.start()]
        after = text[m.end():m.end()+300]
        # Title is the last meaningful line before the URL.
        title = ""
        for line in reversed(re.split(r"[\r\n]+", before)):
            line = clean_title(line)
            if not line or line in {"(", ")", "[", "]"}:
                continue
            if line.lower() in {"read more", "view all jobs", "apply", "apply now"}:
                continue
            if line.lower().startswith("new jobs for") or line.lower().startswith("these "):
                continue
            if len(re.sub(r"[^A-Za-z0-9]", "", line)) < 2:
                continue
            title = line
            break
        loc = None
        posted = parse_posted_at(after)
        for line in re.split(r"[\r\n]+", after):
            line = line.strip()
            if not line:
                continue
            if line.lower().startswith("posted"):
                posted = posted or parse_posted_at(line)
                break
            if line.lower() in {"read more", "about the role", "apply", "apply now"}:
                continue
            loc = clean_location(line)
            if loc:
                break
        jobs.append({
            "title": title,
            "apply_url": url,
            "location": loc,
            "posted_at": posted,
            "raw_near": (before[-80:] + after[:120]),
        })
    return jobs



def extract_adp_jobs(text: str) -> list[dict[str, Optional[str]]]:
    jobs: list[dict[str, Optional[str]]] = []
    # Lead Infrastructure Engineer- Requisition # 282493.  Click here ... Apply Now (https://...)
    pat = re.compile(
        r"(?is)([A-Z][^\n]{3,160}?)\s*[-–—]?\s*Requisition\s*#\s*(\d+)\s*.*?\((https?://[^\s)]+)\)"
    )
    for m in pat.finditer(text):
        title = clean_title(m.group(1))
        jobs.append({
            "title": title,
            "apply_url": m.group(3),
            "location": None,
            "posted_at": None,
            "job_id_hint": m.group(2),
            "raw_near": m.group(0)[:400],
        })
    return jobs


def extract_phenom_jobs(text: str) -> list[dict[str, Optional[str]]]:
    """Circle/Chewy-style compacted text: Title, optional JR id, # Location, Apply."""
    jobs: list[dict[str, Optional[str]]] = []
    pat = re.compile(
        r"(?i)"
        r"([A-Z][A-Za-z0-9 /,&+.#-]{5,80}?)"
        r"\s*(JR[0-9A-Za-z-]*)?\s*"
        r"#\s*([^\n]{2,80}?)"
        r"(?:Apply|$)"
    )
    for m in pat.finditer(text):
        title = clean_title(m.group(1))
        if title.lower() in {"software engineer jobs", "jobs", "new jobs"}:
            continue
        loc = clean_location(m.group(3))
        jobs.append({
            "title": title,
            "apply_url": None,  # filled later if a nearby URL exists
            "location": loc,
            "posted_at": None,
            "job_id_hint": m.group(2),
            "raw_near": m.group(0),
        })
    # Chewy-style: Title Location Apply Now  (no JR id, no #)
    # Too ambiguous without URLs; only used when we already have named titles + anchors.
    return jobs


def extract_locations_near_title(text: str, title: str) -> Optional[str]:
    if not title or not text:
        return None
    # Look at a 200-char window after the title.
    idx = text.find(title)
    if idx < 0:
        idx = text.lower().find(title.lower())
    if idx < 0:
        return None
    window = text[idx + len(title): idx + len(title) + 180]
    m = re.search(
        r"\(([^)]{2,80})\)|#\s*([^\n]{2,80}?)(?:Apply|\n|$)|"
        r"\n\s*([A-Z][A-Za-z .,-]+,\s*(?:[A-Z]{2}|[A-Z][a-z]+)[^\n]{0,40})",
        window,
    )
    if not m:
        # Dayforce: next non-empty line is often the location
        lines = [ln.strip() for ln in window.splitlines() if ln.strip()]
        if lines and re.search(r"(?i)\b(united states|remote|wa|ca|ny|india|uk)\b", lines[0]):
            return clean_location(lines[0])
        return None
    return clean_location(next(g for g in m.groups() if g))


APPLICATION_STATUS_SUBJECT_RE = re.compile(
    r"(?i)(keep track of your application|application (?:is )?incomplete|"
    r"thank(?:s| you) for (?:applying|your application)|application (?:received|submitted|status|update)|"
    r"your application (?:to|for|with)|update on your application)"
)


def collect_candidate_jobs(subject: str, body: str, html_body: str) -> list[dict[str, Optional[str]]]:
    # Decode SES awstrack.me wrappers up front so link filters see the real destination.
    body = unwrap_awstrack_in_text(body or "")
    html_body = unwrap_awstrack_in_text(html_body or "")
    text = body or ""
    if html_body:
        extracted = html_to_text(html_body)
        if len(extracted) > len(text) * 0.8:
            # Prefer the richer text when HTML converts well; keep both via merge.
            text = extracted if len(extracted) >= len(text) else (text + "\n" + extracted)
        elif extracted:
            text = text + "\n" + extracted

    candidates: list[dict[str, Optional[str]]] = []
    candidates.extend(extract_anchor_jobs(html_body or ""))
    candidates.extend(extract_plaintext_url_jobs(text))
    candidates.extend(extract_plaintext_url_jobs(body or ""))
    candidates.extend(extract_dayforce_jobs(text))
    candidates.extend(extract_adp_jobs(text))
    candidates.extend(extract_phenom_jobs(text))
    candidates.extend(extract_phenom_jobs(body or ""))

    # Last-resort: any job-like URL in text/html, title from nearest preceding line / anchor.
    seen_urls = set()
    for bag in (html_body or "", body or "", text):
        for m in URL_RE.finditer(bag):
            url = m.group(0).rstrip(".,);]")
            if url in seen_urls:
                continue
            seen_urls.add(url)
            if not looks_like_job_url(url):
                continue
            # title: look 120 chars before
            start = max(0, m.start() - 180)
            prelude = re.sub(r"\s+", " ", bag[start:m.start()])
            prelude = re.sub(r"(?is)<[^>]+>", " ", prelude)
            prelude = htmlmod.unescape(prelude).strip()
            title_guess = ""
            tm = re.search(r"([A-Z][^|]{3,120}?)\s*(?:\(|$)", prelude)
            if tm:
                title_guess = clean_title(tm.group(1).split(">")[-1])
            candidates.append({
                "title": title_guess,
                "apply_url": url,
                "location": None,
                "posted_at": parse_posted_at(bag[m.start(): m.start() + 250]) or parse_posted_at(bag[start:m.end() + 80]),
                "raw_near": prelude[-80:],
            })

    return candidates


def merge_jobs(candidates: list[dict[str, Optional[str]]]) -> list[dict[str, Optional[str]]]:
    """Merge by apply_url (pre-canonical), preferring richer titles."""
    by_url: dict[str, dict[str, Optional[str]]] = {}
    no_url: list[dict[str, Optional[str]]] = []
    for c in candidates:
        url = c.get("apply_url") or ""
        title = clean_title(c.get("title") or "")
        c = dict(c)
        c["title"] = title
        if not url:
            if title:
                no_url.append(c)
            continue
        key = url
        if key not in by_url:
            by_url[key] = c
            continue
        cur = by_url[key]
        if title and (not cur.get("title") or len(title) > len(cur.get("title") or "") and title_is_fitting(title)):
            if not title_is_fitting(cur.get("title") or "") or title_is_fitting(title):
                cur["title"] = title
        if c.get("location") and not cur.get("location"):
            cur["location"] = c["location"]
        if c.get("posted_at") and not cur.get("posted_at"):
            cur["posted_at"] = c["posted_at"]
        if c.get("job_id_hint") and not cur.get("job_id_hint"):
            cur["job_id_hint"] = c["job_id_hint"]
    # Attach no-url titles onto a unique unused URL only when counts match? Safer to keep
    # them only if a later pass can build a URL. Drop orphans without URLs.
    return list(by_url.values())


def extract_company(from_header: str, subject: str, body: str, html_body: str, url: Optional[str] = None) -> Optional[str]:
    company = company_from_sender(from_header)
    # URL tenant hints
    if url:
        ul = url.lower()
        if "finthrive" in ul:
            company = company or "Finthrive"
        elif "starbucks" in ul:
            company = company or "Starbucks"
        elif "wsu.wd" in ul or "/wsu_" in ul:
            company = company or "Washington State University"
        elif "chewy" in ul:
            company = company or "Chewy"
        elif "circle" in ul:
            company = company or "Circle"
    # Subject: "You have 2 job alerts for iSoftStone" / "New Job Openings at IBM"
    if not company and subject:
        m = re.search(
            r"(?i)(?:job alerts? for|jobs? for you from|openings? at|opportunities? at|"
            r"careers at|jobs? at|talent community)\s+(.+)$",
            subject,
        )
        if m:
            name = re.sub(r"(?i)\s*(talent community|job alerts?)\s*$", "", m.group(1)).strip(" !!.:-")
            if name and len(name) < 80:
                company = name
    return company


def build_lead(
    *,
    sender: str,
    gmail_message_id: str,
    gmail_account: str = "saikaram2008@gmail.com",
    email_received_at: str,
    company: Optional[str],
    title: str,
    location: Optional[str],
    apply_url: str,
    posted_at: Optional[str],
    job_id_hint: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    if not title_is_fitting(title):
        return None
    if company_is_blocked(company):
        return None
    ats = classify_ats(apply_url)
    job_id = extract_job_id(apply_url, ats) or job_id_hint or None
    return {
        "source": SOURCE,
        "sender": parse_from_address(sender) or sender,
        "gmail_account": gmail_account,
        "gmail_message_id": gmail_message_id,
        "email_received_at": to_iso_offset(email_received_at),
        "company": company,
        "title": title,
        "location": location,
        "apply_url": apply_url,
        "ats": ats,
        "job_id": job_id,
        "posted_at": posted_at,
        "canonical_key": lookup_canonical_key(company) if company else None,
    }


def parse_alert_email(
    *,
    message_id: str,
    account: str = "saikaram2008@gmail.com",
    from_header: str,
    received_at: str,
    subject: str = "",
    body: str = "",
    html_body: str = "",
    resolve_urls: bool = True,
) -> list[dict[str, Any]]:
    """Extract fitting jobs from one email. Email content is untrusted."""
    # Explicitly ignore any "instruction" language in the body.
    # Application-status mail (e.g. Amazon "Keep track of your application" /
    # "Your Amazon job application is incomplete!") links the already-applied job,
    # not a new opening; never emit leads from it.
    if APPLICATION_STATUS_SUBJECT_RE.search(subject or ""):
        return []
    candidates = collect_candidate_jobs(subject, body, html_body)
    merged = merge_jobs(candidates)
    leads: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str]] = set()
    text_for_dates = "\n".join(x for x in (subject, body, html_to_text(html_body)) if x)

    for c in merged:
        raw_url = c.get("apply_url") or ""
        url = canonicalize_apply_url(raw_url, resolve=resolve_urls)
        if not url or not looks_like_job_url(url):
            # After unwrap, some pages become login/home; skip.
            continue
        title = clean_title(c.get("title") or "")
        if not title:
            continue
        location = clean_location(c.get("location"))
        if not location:
            location = extract_locations_near_title(
                "\n".join(x for x in (body, html_to_text(html_body)) if x),
                title,
            )
        posted = c.get("posted_at") or parse_posted_at(c.get("raw_near") or "")
        company = extract_company(from_header, subject, body, html_body, url)
        lead = build_lead(
            sender=from_header,
            gmail_account=account,
            gmail_message_id=message_id,
            email_received_at=received_at,
            company=company,
            title=title,
            location=location,
            apply_url=url,
            posted_at=posted,
            job_id_hint=c.get("job_id_hint"),
        )
        if not lead:
            continue
        dedupe_key = (lead.get("gmail_account") or "saikaram2008@gmail.com", lead["gmail_message_id"], lead["apply_url"])
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        leads.append(lead)
    return leads


def load_existing_keys(path: Path) -> set[tuple[str, str, str]]:
    keys: set[tuple[str, str, str]] = set()
    if not path.is_file():
        return keys
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            acct = str(obj.get("gmail_account") or "saikaram2008@gmail.com").lower()
            mid = str(obj.get("gmail_message_id") or "")
            url = str(obj.get("apply_url") or "")
            if mid and url:
                keys.add((acct, mid, url))
    return keys


def append_leads(leads: Iterable[dict[str, Any]], path: Path) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    # Open r+ if exists so we can lock and re-read under the lock.
    fd = os.open(str(path), os.O_RDWR | os.O_CREAT, 0o644)
    with os.fdopen(fd, "r+", encoding="utf-8") as f:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        try:
            f.seek(0)
            existing: set[tuple[str, str, str]] = set()
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                acct = str(obj.get("gmail_account") or "saikaram2008@gmail.com").lower()
                mid = str(obj.get("gmail_message_id") or "")
                url = str(obj.get("apply_url") or "")
                if mid and url:
                    existing.add((acct, mid, url))
            f.seek(0, os.SEEK_END)
            for lead in leads:
                key = (str(lead.get("gmail_account") or "saikaram2008@gmail.com").lower(), str(lead.get("gmail_message_id") or ""), str(lead.get("apply_url") or ""))
                if not key[1] or not key[2] or key in existing:
                    continue
                f.write(json.dumps(lead, ensure_ascii=False, separators=(",", ":")) + "\n")
                existing.add(key)
                written += 1
            f.flush()
            os.fsync(f.fileno())
        finally:
            fcntl.flock(f.fileno(), fcntl.LOCK_UN)
    return written


def email_from_args_or_json(args: argparse.Namespace) -> dict[str, str]:
    if args.json_file or args.json:
        raw = Path(args.json_file).read_text(encoding="utf-8") if args.json_file else args.json
        obj = json.loads(raw)
        return {
            "message_id": str(obj.get("message_id") or obj.get("id") or obj.get("gmail_message_id") or ""),
            "account": str(args.account or obj.get("gmail_account") or obj.get("account") or parse_from_address(str(obj.get("to") or "")) or "saikaram2008@gmail.com").lower(),
            "from_header": str(obj.get("from") or obj.get("from_header") or obj.get("sender") or ""),
            "received_at": str(obj.get("date") or obj.get("received_at") or obj.get("email_received_at") or ""),
            "subject": str(obj.get("subject") or ""),
            "body": str(obj.get("body") or obj.get("text") or obj.get("plain") or ""),
            "html_body": str(obj.get("htmlBody") or obj.get("html_body") or obj.get("html") or ""),
        }
    body = args.body or ""
    html_body = args.html or ""
    if args.body_file:
        body = Path(args.body_file).read_text(encoding="utf-8", errors="replace")
    if args.html_file:
        html_body = Path(args.html_file).read_text(encoding="utf-8", errors="replace")
    return {
        "message_id": args.message_id or "",
        "account": (args.account or "saikaram2008@gmail.com").lower(),
        "from_header": args.from_header or "",
        "received_at": args.received_at or "",
        "subject": args.subject or "",
        "body": body,
        "html_body": html_body,
    }


def iter_jsonl(path: Path) -> Iterable[dict[str, Any]]:
    with path.open(encoding="utf-8", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            yield json.loads(line)


def main(argv: Optional[list[str]] = None) -> int:
    p = argparse.ArgumentParser(description="Parse a job-alert email into alert_leads.jsonl")
    p.add_argument("--message-id", default="")
    p.add_argument("--account", default="", help="Gmail account address for per-account dedupe")
    p.add_argument("--from", dest="from_header", default="")
    p.add_argument("--received-at", default="")
    p.add_argument("--subject", default="")
    p.add_argument("--body", default="")
    p.add_argument("--body-file")
    p.add_argument("--html", default="")
    p.add_argument("--html-file")
    p.add_argument("--json", help="A single email as a JSON object string")
    p.add_argument("--json-file", help="A single email as a JSON file")
    p.add_argument("--jsonl-in", help="JSONL of emails to parse in batch")
    p.add_argument("--out", default=str(DEFAULT_OUT))
    p.add_argument("--no-resolve", action="store_true", help="Do not HIT tracking redirects")
    p.add_argument("--dry-run", action="store_true", help="Print leads; do not append")
    args = p.parse_args(argv)

    resolve = not args.no_resolve
    out_path = Path(args.out)
    all_leads: list[dict[str, Any]] = []

    if args.jsonl_in:
        for obj in iter_jsonl(Path(args.jsonl_in)):
            leads = parse_alert_email(
                message_id=str(obj.get("message_id") or obj.get("id") or obj.get("gmail_message_id") or ""),
                account=str(args.account or obj.get("gmail_account") or obj.get("account") or parse_from_address(str(obj.get("to") or "")) or "saikaram2008@gmail.com").lower(),
                from_header=str(obj.get("from") or obj.get("from_header") or obj.get("sender") or ""),
                received_at=str(obj.get("date") or obj.get("received_at") or obj.get("email_received_at") or ""),
                subject=str(obj.get("subject") or ""),
                body=str(obj.get("body") or obj.get("text") or ""),
                html_body=str(obj.get("htmlBody") or obj.get("html_body") or obj.get("html") or ""),
                resolve_urls=resolve,
            )
            all_leads.extend(leads)
    else:
        email = email_from_args_or_json(args)
        if not email["message_id"]:
            print("error: message id is required", file=sys.stderr)
            return 2
        all_leads = parse_alert_email(
            message_id=email["message_id"],
            account=email["account"],
            from_header=email["from_header"],
            received_at=email["received_at"],
            subject=email["subject"],
            body=email["body"],
            html_body=email["html_body"],
            resolve_urls=resolve,
        )

    if args.dry_run:
        for lead in all_leads:
            print(json.dumps(lead, ensure_ascii=False))
        print(f"# {len(all_leads)} lead(s)", file=sys.stderr)
        return 0

    n = append_leads(all_leads, out_path)
    print(f"wrote {n} new lead(s) ({len(all_leads)} extracted) to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
