# Phone Calls to the User

**Status:** Setup recorded on 2026-12-23. Unattended routine test recorded the same day at 1:51 PM Central. Shared CLI `scripts/place_call.py` added the same day so any bot that can run a shell command can place a call. These rules apply to any bot or agent that can place phone calls (Grok Bot, the shared CLI, and any other bot or agent with a phone tool).

Canonical rules also live in [`LOCKED_RULES.yaml`](../LOCKED_RULES.yaml) (`phone_calls`). Operational settings: [`shared_config.yaml`](../shared_config.yaml) (`phone_calls`). Decision log: [`CONTEXT.md`](../CONTEXT.md).

Never write the user's phone number in this repo, in PRs, in shared files, or in messages between bots. Refer to it only as **the user's verified mobile number**. Calls use the verified number already saved for calls.

## Setup (as done on 2026-12-23)

A Grok Bot agent (or any agent with the same phone tools) sets up calls as follows.

1. **Check whether a caller ID is already saved.** If one is saved and still valid, skip verification.

2. **Verify the user's own mobile as caller ID.** A code is texted to the user's verified mobile number. The user replies with that code in chat. Tell the user once what caller ID does:
   - People who are called see this number.
   - Callbacks reach the user's phone.
   - It is used only for these calls.
   - It can be removed anytime.
   - It lasts 45 days, then must be re-verified.

   The user must ask for verification directly. Do not start verification unless the user asked for it.

3. **Place a short test call.** Observed result on 2026-12-23:
   - A test call placed from the user's own verified number reached a "Please enter your password, then press pound" prompt. The phone never rang.
   - A retry from a temporary number rang. The user answered and confirmed they heard the message.
   - **Prefer a temporary number for calls to the user** unless the own-number path is later shown to ring.

4. **Test an unattended call from a scheduled one-time routine.** The purpose was to learn whether a routine can place a call without the user approving it, and whether the routine run has a phone tool. The test ran at 1:51 PM Central on 2026-12-23. It did not place a call because the scheduled routine run has no phone-call tool. The one-time test routine was then deleted. Grok Bot scheduled routine runs still have no built-in phone-call tool. A bot that can run a shell command can place a call with `scripts/place_call.py` after the open-source calling stack below is set up.

5. **Show any phone-call terms or approval cards to the user in chat** so they can accept them. Do not accept those terms on the user's behalf.

## When a bot may call

Call the user only for one of these reasons:

- A recruiter or employer asks for an interview, or asks for a reply within 24 hours.
- The user gets an offer, or a deadline is less than 24 hours away.
- The bot is blocked and needs the user's decision.

Do not call for routine status, daily digests, ordinary application progress, or anything that can wait for chat.

## Call rules

- Grok Bot scheduled routine runs have no built-in phone-call tool. A bot that can run a shell command uses `scripts/place_call.py`, which enforces these rules before dialing.
- If a bot has a built-in phone-call tool, it still follows these same rules.
- Prefer a temporary number for calls to the user. On 2026-12-23 a call from the user's own verified number hit a password prompt and did not ring.
- Keep each call under 30 seconds: say what happened and what is needed.
- No more than 2 calls per day across all bots combined.
- No calls between 10 PM and 8 AM Central.
- If the user does not answer, message them in chat instead.
- Never put the phone number in the repo, PRs, shared files, or messages between bots. Use the verified number already saved for calls.
- These rules apply to any bot or agent that can place phone calls.

## Shared daily cap

The 2-call daily limit is shared. Before placing a call, a bot must account for calls already placed that calendar day (Central) by any bot. If the shared count is already 2, do not call; message the user in chat instead. After a completed or unanswered call attempt that counted toward the cap, record that a call was placed so other bots can see it. Do not record the phone number in that record.

`scripts/place_call.py` keeps that shared log itself. Default path: `runtime/phone_call_log.jsonl` (gitignored). Override with `--log` or `CALL_LOG_PATH`. Each line stores time, bot, reason, and status only.

## Shared command-line calling tool

Any bot that can run a shell command can call the user with:

```bash
python3 scripts/place_call.py \
  --bot JobOps \
  --reason recruiter_or_employer_interview_or_reply_within_24h \
  --message "A recruiter asked for an interview. Check chat for details." \
  --dry-run
```

Drop `--dry-run` only after the stack below is installed and the environment variables are set. Dry-run checks the rules and prints JSON. It does not dial.

Allowed `--reason` values:

- `recruiter_or_employer_interview_or_reply_within_24h`
- `offer_or_deadline_under_24h`
- `bot_blocked_needs_user_decision`

The tool enforces the rules before dialing: allowed reason, message short enough for under 30 seconds, at most 2 calls per America/Chicago calendar day, and no calls from 10 PM to 8 AM America/Chicago. If the user does not answer, it exits with status `no_answer` (exit code 3) and `"message_user_in_chat": true`. The bot then messages the user in chat.

Stdout is one JSON object. Useful exit codes:

- `0` answered, or dry-run ok
- `2` blocked by a call rule
- `3` not answered; message the user in chat
- `4` missing environment or arguments
- `5` telephony or TTS error

### Why Asterisk ARI and espeak-ng

The calling stack is open source:

- **Asterisk** originates the SIP call. A bot only needs to run one Python command; Asterisk's REST Interface (ARI) is HTTP, so the CLI can originate, wait for answer, and hang up without a custom daemon.
- **espeak-ng** speaks the message locally. No cloud TTS account is required.
- **sox** is optional. It resamples the WAV to 8 kHz mono, which Asterisk plays reliably.

FreeSWITCH would also work. Asterisk ARI is the more common package on Linux bots and maps cleanly onto a one-shot CLI.

Reaching a mobile phone still needs a **SIP trunk or telephony provider account**. That account is not open source and may cost money. Asterisk and espeak-ng cannot ring a mobile number by themselves.

### What to install

On the machine that will place calls:

```bash
sudo apt-get update
sudo apt-get install -y asterisk espeak-ng sox
```

Then:

1. Enable Asterisk ARI and HTTP. Example snippets: [`config/asterisk/`](../config/asterisk/).
2. Load the dialplan context `jobbots-outbound`, which answers and plays the generated sound.
3. Configure a PJSIP trunk to your telephony provider. Put trunk secrets in Asterisk config on that machine, not in this repo.
4. Make sure the Asterisk process can read `ASTERISK_SOUNDS_DIR` (default `/var/lib/asterisk/sounds/jobbots`).

### Required environment variables

Set these in the bot runtime. Never commit them.

| Variable | Purpose |
|----------|---------|
| `USER_PHONE_NUMBER` | Destination number. Use a placeholder such as `+1XXXXXXXXXX` in examples. Never write the real number into this repo. |
| `ASTERISK_ARI_URL` | ARI base URL, for example `http://127.0.0.1:8088` |
| `ASTERISK_ARI_USERNAME` | ARI username |
| `ASTERISK_ARI_PASSWORD` | ARI password |
| `SIP_TRUNK_ENDPOINT` | PJSIP trunk endpoint name configured in Asterisk |

Optional:

| Variable | Purpose |
|----------|---------|
| `SIP_CALLER_ID` | Caller ID string shown on the outbound call. Prefer a temporary provider number. |
| `ASTERISK_SOUNDS_DIR` | Directory for generated WAV files |
| `ASTERISK_CONTEXT` | Dialplan context. Default `jobbots-outbound` |
| `CALL_LOG_PATH` | Shared JSONL call log |
| `CALL_RING_TIMEOUT_SECONDS` | How long to ring before treating the call as unanswered. Default 25 |

Example live command, still using a placeholder number:

```bash
export USER_PHONE_NUMBER="+1XXXXXXXXXX"
export ASTERISK_ARI_URL="http://127.0.0.1:8088"
export ASTERISK_ARI_USERNAME="jobbots"
export ASTERISK_ARI_PASSWORD="replace-me"
export SIP_TRUNK_ENDPOINT="mytrunk"

python3 scripts/place_call.py \
  --bot JobOps \
  --reason offer_or_deadline_under_24h \
  --message "You have an offer deadline in under 24 hours. Check chat."
```

Until Asterisk, the SIP trunk, and these environment variables are in place, use `--dry-run` only. Do not place a real call from this repo's tests.
