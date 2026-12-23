#!/usr/bin/env python3
"""Rule-check tests for scripts/place_call.py. These tests never place a call."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "place_call.py"
CHICAGO = ZoneInfo("America/Chicago")

ALLOWED_REASON = "recruiter_or_employer_interview_or_reply_within_24h"
SHORT_MESSAGE = "A recruiter asked for an interview. Check chat for details."
DAYTIME = "2026-12-23T14:00:00-06:00"
QUIET_NIGHT = "2026-12-23T22:30:00-06:00"
QUIET_MORNING = "2026-12-23T07:30:00-06:00"
ALLOWED_MORNING = "2026-12-23T08:00:00-06:00"
PLACEHOLDER_NUMBER = "+1XXXXXXXXXX"


def run_cli(args, env=None, extra_env=None):
    merged = os.environ.copy()
    merged.pop("USER_PHONE_NUMBER", None)
    merged.pop("ASTERISK_ARI_URL", None)
    merged.pop("ASTERISK_ARI_USERNAME", None)
    merged.pop("ASTERISK_ARI_PASSWORD", None)
    merged.pop("SIP_TRUNK_ENDPOINT", None)
    if extra_env:
        merged.update(extra_env)
    if env:
        merged.update(env)
    proc = subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        cwd=str(ROOT),
        env=merged,
        capture_output=True,
        text=True,
    )
    return proc


class PlaceCallRuleTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.log_path = Path(self.tmp.name) / "phone_call_log.jsonl"

    def tearDown(self):
        self.tmp.cleanup()

    def base_args(self, **overrides):
        values = {
            "--bot": "JobOps",
            "--reason": ALLOWED_REASON,
            "--message": SHORT_MESSAGE,
            "--dry-run": None,
            "--log": str(self.log_path),
            "--now": DAYTIME,
        }
        values.update(overrides)
        args = []
        for key, value in values.items():
            if value is None:
                args.append(key)
            else:
                args.extend([key, value])
        return args

    def parse_stdout(self, proc):
        self.assertTrue(proc.stdout.strip(), msg=f"empty stdout; stderr={proc.stderr}")
        return json.loads(proc.stdout)

    def test_help_lists_examples_and_dry_run(self):
        proc = run_cli(["--help"])
        self.assertEqual(proc.returncode, 0)
        self.assertIn("--dry-run", proc.stdout)
        self.assertIn("--reason", proc.stdout)
        self.assertIn("Examples:", proc.stdout)

    def test_allowed_reason_dry_run_succeeds_without_dialing(self):
        proc = run_cli(self.base_args())
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(payload["status"], "dry_run_ok")
        self.assertFalse(payload["dialed"])
        self.assertFalse(self.log_path.exists())

    def test_rejects_disallowed_reason(self):
        proc = run_cli(self.base_args(**{"--reason": "daily_digest"}))
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(payload["status"], "blocked")
        self.assertEqual(payload["block"], "reason")
        self.assertFalse(payload["dialed"])

    def test_accepts_each_allowed_reason(self):
        reasons = [
            "recruiter_or_employer_interview_or_reply_within_24h",
            "offer_or_deadline_under_24h",
            "bot_blocked_needs_user_decision",
        ]
        for reason in reasons:
            with self.subTest(reason=reason):
                proc = run_cli(self.base_args(**{"--reason": reason}))
                payload = self.parse_stdout(proc)
                self.assertEqual(proc.returncode, 0, proc.stderr)
                self.assertEqual(payload["status"], "dry_run_ok")

    def test_rejects_message_too_long_for_30_seconds(self):
        long_message = " ".join(["interview"] * 80)
        proc = run_cli(self.base_args(**{"--message": long_message}))
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(payload["status"], "blocked")
        self.assertEqual(payload["block"], "message_length")
        self.assertFalse(payload["dialed"])

    def test_rejects_empty_message(self):
        proc = run_cli(self.base_args(**{"--message": "   "}))
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(payload["block"], "message_length")

    def test_quiet_hours_block_late_night(self):
        proc = run_cli(self.base_args(**{"--now": QUIET_NIGHT}))
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(payload["block"], "quiet_hours")
        self.assertFalse(payload["dialed"])

    def test_quiet_hours_block_early_morning(self):
        proc = run_cli(self.base_args(**{"--now": QUIET_MORNING}))
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(payload["block"], "quiet_hours")

    def test_calls_allowed_at_8am_chicago(self):
        proc = run_cli(self.base_args(**{"--now": ALLOWED_MORNING}))
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(payload["status"], "dry_run_ok")

    def test_daily_cap_blocks_third_call(self):
        entries = [
            {
                "time": "2026-12-23T10:00:00-06:00",
                "bot": "EarlySignal",
                "reason": ALLOWED_REASON,
                "status": "answered",
            },
            {
                "time": "2026-12-23T11:00:00-06:00",
                "bot": "ApplyEngine",
                "reason": "offer_or_deadline_under_24h",
                "status": "no_answer",
            },
        ]
        self.log_path.write_text("".join(json.dumps(e) + "\n" for e in entries))
        proc = run_cli(self.base_args())
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(payload["block"], "daily_cap")
        self.assertEqual(payload["calls_today"], 2)
        self.assertFalse(payload["dialed"])

    def test_daily_cap_ignores_previous_chicago_day(self):
        entries = [
            {
                "time": "2026-12-22T23:00:00-06:00",
                "bot": "JobOps",
                "reason": ALLOWED_REASON,
                "status": "answered",
            },
            {
                "time": "2026-12-22T21:00:00-06:00",
                "bot": "TsentaBot",
                "reason": "bot_blocked_needs_user_decision",
                "status": "answered",
            },
        ]
        self.log_path.write_text("".join(json.dumps(e) + "\n" for e in entries))
        proc = run_cli(self.base_args())
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(payload["status"], "dry_run_ok")
        self.assertEqual(payload["calls_today"], 0)

    def test_dry_run_does_not_require_phone_or_sip_env(self):
        proc = run_cli(self.base_args())
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(payload["status"], "dry_run_ok")
        combined = proc.stdout + proc.stderr
        self.assertNotIn(PLACEHOLDER_NUMBER, combined)

    def test_live_mode_without_env_fails_before_dialing(self):
        args = self.base_args()
        args.remove("--dry-run")
        proc = run_cli(args)
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 4)
        self.assertEqual(payload["status"], "missing_config")
        self.assertFalse(payload["dialed"])
        self.assertFalse(self.log_path.exists())

    def test_output_and_log_never_include_phone_number(self):
        args = self.base_args()
        args.remove("--dry-run")
        proc = run_cli(
            args,
            extra_env={
                "USER_PHONE_NUMBER": PLACEHOLDER_NUMBER,
                "ASTERISK_ARI_URL": "http://127.0.0.1:9",
                "ASTERISK_ARI_USERNAME": "ari-user",
                "ASTERISK_ARI_PASSWORD": "ari-secret",
                "SIP_TRUNK_ENDPOINT": "PJSIP/trunk",
                "PLACE_CALL_BACKEND": "unreachable",
            },
        )
        combined = proc.stdout + proc.stderr
        self.assertNotIn(PLACEHOLDER_NUMBER, combined)
        self.assertNotIn("ari-secret", combined)
        if self.log_path.exists():
            self.assertNotIn(PLACEHOLDER_NUMBER, self.log_path.read_text())

    def test_no_answer_status_tells_bot_to_message_chat(self):
        args = self.base_args()
        args.remove("--dry-run")
        proc = run_cli(
            args,
            extra_env={
                "USER_PHONE_NUMBER": PLACEHOLDER_NUMBER,
                "ASTERISK_ARI_URL": "http://127.0.0.1:8088",
                "ASTERISK_ARI_USERNAME": "ari-user",
                "ASTERISK_ARI_PASSWORD": "ari-secret",
                "SIP_TRUNK_ENDPOINT": "PJSIP/trunk",
                "PLACE_CALL_BACKEND": "fake_no_answer",
            },
        )
        payload = self.parse_stdout(proc)
        self.assertEqual(proc.returncode, 3)
        self.assertEqual(payload["status"], "no_answer")
        self.assertTrue(payload["message_user_in_chat"])
        self.assertTrue(self.log_path.exists())
        logged = json.loads(self.log_path.read_text().splitlines()[0])
        self.assertEqual(logged["bot"], "JobOps")
        self.assertEqual(logged["reason"], ALLOWED_REASON)
        self.assertNotIn("phone", json.dumps(logged).lower())
        self.assertNotIn(PLACEHOLDER_NUMBER, self.log_path.read_text())

    def test_chicago_calendar_day_uses_america_chicago(self):
        # 2026-12-24 05:30 UTC is still 2026-12-23 evening in Chicago.
        now = datetime(2026, 12, 24, 5, 30, tzinfo=ZoneInfo("UTC")).astimezone(CHICAGO)
        self.assertEqual(now.date().isoformat(), "2026-12-23")
        entries = [
            {
                "time": "2026-12-23T21:00:00-06:00",
                "bot": "JobOps",
                "reason": ALLOWED_REASON,
                "status": "answered",
            },
            {
                "time": "2026-12-23T21:30:00-06:00",
                "bot": "EarlySignal",
                "reason": ALLOWED_REASON,
                "status": "answered",
            },
        ]
        self.log_path.write_text("".join(json.dumps(e) + "\n" for e in entries))
        proc = run_cli(self.base_args(**{"--now": "2026-12-24T05:30:00+00:00"}))
        payload = self.parse_stdout(proc)
        # 05:30 UTC is 23:30 previous evening Chicago, so quiet hours apply first.
        self.assertEqual(proc.returncode, 2)
        self.assertIn(payload["block"], {"quiet_hours", "daily_cap"})


if __name__ == "__main__":
    unittest.main()
