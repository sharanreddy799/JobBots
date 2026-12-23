#!/usr/bin/env python3
"""place_call.py — shared outbound call tool for JobBots.

A bot runs this CLI with a reason and a short spoken message. The tool
enforces the locked call rules, then (unless --dry-run) originates a call
through Asterisk ARI and speaks the message with local TTS (espeak-ng).

The destination number and SIP/ARI secrets come only from environment
variables. This script never prints, logs, or stores a phone number.

Docs: docs/PHONE_CALLS.md
"""

from __future__ import annotations

import argparse
import base64
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, time as dt_time
from pathlib import Path
from zoneinfo import ZoneInfo

CHICAGO = ZoneInfo("America/Chicago")
ALLOWED_REASONS = (
    "recruiter_or_employer_interview_or_reply_within_24h",
    "offer_or_deadline_under_24h",
    "bot_blocked_needs_user_decision",
)
MAX_CALLS_PER_DAY = 2
MAX_DURATION_SECONDS = 30
# Conservative spoken-rate budget so the message stays under 30 seconds.
MAX_MESSAGE_WORDS = 60
MAX_MESSAGE_CHARS = 400
QUIET_START = dt_time(22, 0)
QUIET_END = dt_time(8, 0)
COUNTED_STATUSES = {"answered", "no_answer", "completed"}
PHONE_LIKE = re.compile(r"(?:\+?\d[\d\-\.\s\(\)]{6,}\d)")
DEFAULT_LOG = os.environ.get(
    "CALL_LOG_PATH",
    str(Path(__file__).resolve().parents[1] / "runtime" / "phone_call_log.jsonl"),
)

EXIT_OK = 0
EXIT_BLOCKED = 2
EXIT_NO_ANSWER = 3
EXIT_MISSING_CONFIG = 4
EXIT_TELEPHONY = 5


def emit(payload, code):
    print(json.dumps(payload, separators=(",", ":")))
    sys.exit(code)


def redact(text, secrets=()):
    out = str(text)
    for secret in secrets:
        if secret:
            out = out.replace(secret, "[redacted]")
    return PHONE_LIKE.sub("[redacted]", out)


def parse_now(value):
    if not value:
        return datetime.now(CHICAGO)
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    parsed = datetime.fromisoformat(raw)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=CHICAGO)
    return parsed.astimezone(CHICAGO)


def in_quiet_hours(now):
    local = now.astimezone(CHICAGO).time()
    return local >= QUIET_START or local < QUIET_END


def estimate_seconds(message):
    words = message.split()
    # ~150 wpm plus a short lead-in.
    return max(1.0, (len(words) / 2.5) + 1.0)


def message_too_long(message):
    text = message.strip()
    if not text:
        return True
    if len(text) > MAX_MESSAGE_CHARS:
        return True
    if len(text.split()) > MAX_MESSAGE_WORDS:
        return True
    return estimate_seconds(text) > MAX_DURATION_SECONDS


def chicago_date(ts):
    if isinstance(ts, datetime):
        return ts.astimezone(CHICAGO).date()
    return parse_now(str(ts)).date()


def read_log(path):
    entries = []
    if not path.exists():
        return entries
    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    return entries


def calls_today(entries, now):
    today = now.astimezone(CHICAGO).date()
    count = 0
    for entry in entries:
        status = str(entry.get("status") or "")
        if status not in COUNTED_STATUSES:
            continue
        stamp = entry.get("time")
        if not stamp:
            continue
        try:
            if chicago_date(stamp) == today:
                count += 1
        except ValueError:
            continue
    return count


def append_log(path, entry):
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(entry, separators=(",", ":")) + "\n"
    with path.open("a+", encoding="utf-8") as handle:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        handle.write(line)
        handle.flush()
        os.fsync(handle.fileno())
        fcntl.flock(handle.fileno(), fcntl.LOCK_UN)


def lock_path_for(path):
    return path.with_name(path.name + ".lock")


def load_log_locked(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = lock_path_for(path).open("a+", encoding="utf-8")
    fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
    return handle, read_log(path)


def unlock_log(handle):
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    finally:
        handle.close()


def required_live_env():
    names = (
        "USER_PHONE_NUMBER",
        "ASTERISK_ARI_URL",
        "ASTERISK_ARI_USERNAME",
        "ASTERISK_ARI_PASSWORD",
        "SIP_TRUNK_ENDPOINT",
    )
    missing = [name for name in names if not (os.environ.get(name) or "").strip()]
    return missing


def normalize_destination(raw):
    digits = re.sub(r"[^\d+]", "", raw.strip())
    if digits.startswith("00"):
        digits = "+" + digits[2:]
    return digits


def ari_request(method, url, username, password, body=None, timeout=15):
    data = None if body is None else json.dumps(body).encode("utf-8")
    token = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    headers = {
        "Authorization": "Basic " + token,
        "Content-Type": "application/json",
    }
    req = urllib.request.Request(url, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            txt = resp.read().decode("utf-8")
            return resp.status, json.loads(txt) if txt.strip() else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"ARI HTTP {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"ARI network error: {exc.reason}") from exc


def synthesize_wav(message, wav_path):
    espeak = shutil.which("espeak-ng") or shutil.which("espeak")
    if not espeak:
        raise RuntimeError("espeak-ng is not installed")
    subprocess.run(
        [espeak, "-w", str(wav_path), message],
        check=True,
        capture_output=True,
        text=True,
    )
    sox = shutil.which("sox")
    if sox:
        converted = wav_path.with_suffix(".8k.wav")
        subprocess.run(
            [sox, str(wav_path), "-r", "8000", "-c", "1", str(converted)],
            check=True,
            capture_output=True,
            text=True,
        )
        converted.replace(wav_path)


def wav_duration_seconds(wav_path):
    soxi = shutil.which("soxi")
    if soxi:
        proc = subprocess.run(
            [soxi, "-D", str(wav_path)],
            check=True,
            capture_output=True,
            text=True,
        )
        return float(proc.stdout.strip())
    # Fallback: PCM WAV header duration.
    with wav_path.open("rb") as handle:
        header = handle.read(44)
    if len(header) < 44 or header[0:4] != b"RIFF":
        return None
    byte_rate = int.from_bytes(header[28:32], "little")
    data_size = int.from_bytes(header[40:44], "little")
    if byte_rate <= 0:
        return None
    return data_size / float(byte_rate)


def asterisk_place_call(message, secrets):
    base = os.environ["ASTERISK_ARI_URL"].rstrip("/")
    user = os.environ["ASTERISK_ARI_USERNAME"]
    password = os.environ["ASTERISK_ARI_PASSWORD"]
    trunk = os.environ["SIP_TRUNK_ENDPOINT"].strip()
    dest = normalize_destination(os.environ["USER_PHONE_NUMBER"])
    sounds_dir = Path(
        os.environ.get("ASTERISK_SOUNDS_DIR", "/var/lib/asterisk/sounds/jobbots")
    )
    ring_timeout = int(os.environ.get("CALL_RING_TIMEOUT_SECONDS", "25"))

    sounds_dir.mkdir(parents=True, exist_ok=True)
    sound_name = f"jobbots/call_{int(time.time())}_{os.getpid()}"
    wav_path = sounds_dir / (Path(sound_name).name + ".wav")

    synthesize_wav(message, wav_path)
    duration = wav_duration_seconds(wav_path)
    if duration is not None and duration > MAX_DURATION_SECONDS:
        wav_path.unlink(missing_ok=True)
        return {
            "status": "blocked",
            "block": "message_length",
            "dialed": False,
            "detail": "Spoken audio is longer than 30 seconds.",
        }

    endpoint = f"PJSIP/{dest}@{trunk}"
    context = os.environ.get("ASTERISK_CONTEXT", "jobbots-outbound").strip() or "jobbots-outbound"
    try:
        _, channel = ari_request(
            "POST",
            f"{base}/ari/channels",
            user,
            password,
            body={
                "endpoint": endpoint,
                "extension": "s",
                "context": context,
                "priority": 1,
                "timeout": ring_timeout,
                "callerId": os.environ.get("SIP_CALLER_ID", "JobBots"),
                "variables": {"JOBBOTS_SOUND": sound_name},
            },
        )
    except Exception as exc:
        wav_path.unlink(missing_ok=True)
        raise RuntimeError(redact(str(exc), secrets + (dest, endpoint))) from exc

    channel_id = (channel or {}).get("id")
    if not channel_id:
        wav_path.unlink(missing_ok=True)
        raise RuntimeError("ARI originate returned no channel id")

    answered = False
    deadline = time.time() + ring_timeout + 5
    try:
        while time.time() < deadline:
            try:
                _, info = ari_request(
                    "GET",
                    f"{base}/ari/channels/{urllib.parse.quote(channel_id)}",
                    user,
                    password,
                )
            except RuntimeError as exc:
                if "ARI HTTP 404" in str(exc):
                    break
                raise
            state = str((info or {}).get("state") or "")
            if state == "Up":
                answered = True
                break
            time.sleep(0.5)

        if not answered:
            try:
                ari_request(
                    "DELETE",
                    f"{base}/ari/channels/{urllib.parse.quote(channel_id)}",
                    user,
                    password,
                )
            except RuntimeError:
                pass
            return {"status": "no_answer", "dialed": True}

        # Dialplan context jobbots-outbound answers and Playback()s JOBBOTS_SOUND.
        play_wait = min(MAX_DURATION_SECONDS, (duration or estimate_seconds(message)) + 2)
        time.sleep(play_wait)
        try:
            ari_request(
                "DELETE",
                f"{base}/ari/channels/{urllib.parse.quote(channel_id)}",
                user,
                password,
            )
        except RuntimeError:
            pass
        return {"status": "answered", "dialed": True}
    finally:
        wav_path.unlink(missing_ok=True)


def fake_backend(name):
    if name == "fake_no_answer":
        return {"status": "no_answer", "dialed": True}
    if name == "fake_answered":
        return {"status": "answered", "dialed": True}
    if name == "unreachable":
        raise RuntimeError("ARI network error: connection refused")
    raise RuntimeError(f"unknown PLACE_CALL_BACKEND {name}")


def build_parser():
    parser = argparse.ArgumentParser(
        description=(
            "Place a short phone call to the user after enforcing JobBots call rules. "
            "Destination number and SIP credentials come only from environment variables."
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  python3 scripts/place_call.py --bot JobOps --reason recruiter_or_employer_interview_or_reply_within_24h --message "A recruiter asked for an interview. Check chat." --dry-run
  python3 scripts/place_call.py --bot ApplyEngine --reason bot_blocked_needs_user_decision --message "ApplyEngine is blocked and needs your decision. Check chat."
  python3 scripts/place_call.py --help

Allowed --reason values:
  recruiter_or_employer_interview_or_reply_within_24h
  offer_or_deadline_under_24h
  bot_blocked_needs_user_decision

Required live-call environment variables:
  USER_PHONE_NUMBER ASTERISK_ARI_URL ASTERISK_ARI_USERNAME
  ASTERISK_ARI_PASSWORD SIP_TRUNK_ENDPOINT

Exit codes:
  0 answered or dry-run ok
  2 blocked by a call rule
  3 not answered; message the user in chat
  4 missing environment or arguments
  5 telephony or TTS error
""",
    )
    parser.add_argument("--bot", required=True, help="Calling bot name, e.g. JobOps")
    parser.add_argument("--reason", required=True, help="Locked call reason key")
    parser.add_argument("--message", required=True, help="Short message to speak")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Check rules and print the plan without dialing",
    )
    parser.add_argument(
        "--log",
        default=DEFAULT_LOG,
        help="Shared call log path (JSONL). Records time, bot, and reason only.",
    )
    parser.add_argument(
        "--now",
        default=os.environ.get("PLACE_CALL_NOW"),
        help="Override current time (ISO-8601). For dry-run and tests.",
    )
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    secrets = (
        os.environ.get("USER_PHONE_NUMBER") or "",
        os.environ.get("ASTERISK_ARI_PASSWORD") or "",
        os.environ.get("ASTERISK_ARI_USERNAME") or "",
    )

    try:
        now = parse_now(args.now)
    except ValueError:
        emit(
            {
                "status": "missing_config",
                "dialed": False,
                "detail": "Could not parse --now / PLACE_CALL_NOW as ISO-8601.",
            },
            EXIT_MISSING_CONFIG,
        )

    bot = args.bot.strip()
    reason = args.reason.strip()
    message = args.message.strip()
    log_path = Path(args.log)

    def blocked(block, detail, extra=None):
        payload = {
            "status": "blocked",
            "block": block,
            "dialed": False,
            "bot": bot,
            "reason": reason,
            "detail": detail,
            "message_user_in_chat": True,
        }
        if extra:
            payload.update(extra)
        emit(payload, EXIT_BLOCKED)

    if not bot:
        emit(
            {
                "status": "missing_config",
                "dialed": False,
                "detail": " --bot is required. Example: --bot JobOps",
            },
            EXIT_MISSING_CONFIG,
        )

    if reason not in ALLOWED_REASONS:
        blocked(
            "reason",
            "Reason is not allowed. Use one of: " + ", ".join(ALLOWED_REASONS),
        )

    if message_too_long(message):
        blocked(
            "message_length",
            "Message must be non-empty and short enough to speak in under 30 seconds.",
        )

    if PHONE_LIKE.search(message):
        blocked(
            "message_privacy",
            "Message must not contain a phone number.",
        )

    if in_quiet_hours(now):
        blocked(
            "quiet_hours",
            "No calls between 10 PM and 8 AM America/Chicago.",
        )

    handle, entries = load_log_locked(log_path)
    try:
        today_count = calls_today(entries, now)
        if today_count >= MAX_CALLS_PER_DAY:
            blocked(
                "daily_cap",
                "Already placed 2 calls today across all bots. Message the user in chat.",
                extra={"calls_today": today_count},
            )

        plan = {
            "bot": bot,
            "reason": reason,
            "message": message,
            "estimated_seconds": round(estimate_seconds(message), 1),
            "calls_today": today_count,
            "timezone": "America/Chicago",
            "now": now.isoformat(),
        }

        if args.dry_run:
            emit(
                {
                    "status": "dry_run_ok",
                    "dialed": False,
                    "would_dial": True,
                    **plan,
                },
                EXIT_OK,
            )

        missing = required_live_env()
        backend = (os.environ.get("PLACE_CALL_BACKEND") or "asterisk").strip()
        if backend == "asterisk" and missing:
            emit(
                {
                    "status": "missing_config",
                    "dialed": False,
                    "detail": "Missing environment variables: " + ", ".join(missing),
                    "message_user_in_chat": True,
                },
                EXIT_MISSING_CONFIG,
            )
        if backend != "asterisk" and missing:
            # Fake backends still expect the same env names so live wiring is tested.
            emit(
                {
                    "status": "missing_config",
                    "dialed": False,
                    "detail": "Missing environment variables: " + ", ".join(missing),
                    "message_user_in_chat": True,
                },
                EXIT_MISSING_CONFIG,
            )

        try:
            if backend == "asterisk":
                result = asterisk_place_call(message, secrets)
            else:
                result = fake_backend(backend)
        except Exception as exc:
            emit(
                {
                    "status": "telephony_error",
                    "dialed": False,
                    "detail": redact(str(exc), secrets),
                    "message_user_in_chat": True,
                },
                EXIT_TELEPHONY,
            )

        if result.get("status") == "blocked":
            blocked(result.get("block") or "message_length", result.get("detail") or "")

        status = result["status"]
        dialed = bool(result.get("dialed"))
        if dialed and status in COUNTED_STATUSES:
            append_log(
                log_path,
                {
                    "time": now.isoformat(),
                    "bot": bot,
                    "reason": reason,
                    "status": status,
                },
            )

        if status == "no_answer":
            emit(
                {
                    "status": "no_answer",
                    "dialed": True,
                    "message_user_in_chat": True,
                    "detail": "Call was not answered. Message the user in chat.",
                    **plan,
                    "calls_today": today_count + 1,
                },
                EXIT_NO_ANSWER,
            )

        emit(
            {
                "status": status,
                "dialed": dialed,
                "message_user_in_chat": False,
                **plan,
                "calls_today": today_count + (1 if dialed else 0),
            },
            EXIT_OK,
        )
    finally:
        unlock_log(handle)


if __name__ == "__main__":
    main()
