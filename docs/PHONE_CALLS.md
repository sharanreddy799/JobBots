# Phone Calls to the User

**Status:** Setup recorded on 2026-12-23. Unattended routine test recorded the same day at 1:51 PM Central. These rules apply to any bot or agent that can place phone calls (Grok Bot and any other bot or agent with a phone tool).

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

4. **Test an unattended call from a scheduled one-time routine.** The purpose was to learn whether a routine can place a call without the user approving it, and whether the routine run has a phone tool. The test ran at 1:51 PM Central on 2026-12-23. It did not place a call because the scheduled routine run has no phone-call tool. The one-time test routine was then deleted. **Scheduled routine runs cannot place phone calls.** Calls to the user can only be placed from an interactive chat session.

5. **Show any phone-call terms or approval cards to the user in chat** so they can accept them. Do not accept those terms on the user's behalf.

## When a bot may call

Call the user only for one of these reasons:

- A recruiter or employer asks for an interview, or asks for a reply within 24 hours.
- The user gets an offer, or a deadline is less than 24 hours away.
- The bot is blocked and needs the user's decision.

Do not call for routine status, daily digests, ordinary application progress, or anything that can wait for chat.

## Call rules

- Scheduled routine runs cannot place phone calls. Place calls to the user only from an interactive chat session.
- Prefer a temporary number for calls to the user. On 2026-12-23 a call from the user's own verified number hit a password prompt and did not ring.
- Keep each call under 30 seconds: say what happened and what is needed.
- No more than 2 calls per day across all bots combined.
- No calls between 10 PM and 8 AM Central.
- If the user does not answer, message them in chat instead.
- Never put the phone number in the repo, PRs, shared files, or messages between bots. Use the verified number already saved for calls.
- These rules apply to any bot or agent that can place phone calls.

## Shared daily cap

The 2-call daily limit is shared. Before placing a call, a bot must account for calls already placed that calendar day (Central) by any bot. If the shared count is already 2, do not call; message the user in chat instead. After a completed or unanswered call attempt that counted toward the cap, record that a call was placed so other bots can see it. Do not record the phone number in that record.
