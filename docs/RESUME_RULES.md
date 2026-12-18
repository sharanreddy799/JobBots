# Resume Creation & Tailoring Rules

These rules are agent-agnostic. Claude, Codex, Gemini, Grok, or any other agent must follow them exactly when generating or tailoring resumes.

**Reference standard:** The Bloomberg Sr SWE referral PDF (`SaiKaram_Bloomberg_10054501_v5.pdf`) is the current locked example of density, framing, and content choices.

## Modular Bases (v5)
- Three tracks: **Backend/API**, **Data/Platform**, **Full-Stack**.
- Always start from the locked base and adapt. Never invent employers, titles, or dates.
- Dates locked:
  - Auger: May 2025 – Aug 2026 (Contractor May–Nov 2025; Full-time Dec 2025–Aug 2026)
  - Quadrant: Oct 2024 – Apr 2025
  - Infor: Jul 2019 – Aug 2022
  - Troy MS: Aug 2022 – May 2024
- Auger experience must remain on the resume.
- **Auger blacklist is personal to Sai only** (do not apply to Auger jobs). Others should remove or replace it in `shared_config.yaml`.

## Structure (from Bloomberg reference)
- One full page, no large white space.
- Header with contact, LinkedIn, GitHub, and Springer ACR'24 paper.
- Prefer starting directly with Experience (summary is optional; omit if it costs bullet density).
- Typical density: 7 Auger + 3 Quadrant + 4 Infor bullets.
- Projects: Multi-Agent Orchestration Platform (reframed, no job-search volume numbers) + Springer ACR'24 publication preferred over personal portfolio when space is tight.
- Skills: categorized, truthful only. AI-Assisted Development, Testing & Delivery, Observability allowed when supported by bullets.

## Tailoring Rules
- ~80% match on required + preferred JD keywords (truthful only).
- Stronger wording + locked metrics ranges allowed if semantically correct and form a coherent story relevant to the JD.
- Every Experience bullet should follow outcome + metric + how/tech (Google XYZ style).
- Auger bullets use 0-to-1 builder/owner framing (Designed, Built, Launched, Shipped, Owned). At most one optimization bullet.
- Infor may use optimization framing.
- Soft skills (high agency, bias for action, ownership) can appear in summary when a summary is used, flexed to company values.
- No AI buzzwords (leveraged, spearheaded, cutting-edge, seamless, robust, utilize, delve, etc.).
- No em dashes. Varied opening verbs.
- Never claim unworked stacks (LangChain, LangGraph, C#, Rails, Go, Rust, C++, etc.).
- MCP and AI-native workflows (Cursor, Claude, Codex) are allowed when grounded in real work and reframed appropriately.

## Locked Form Answers (all agents)
- AI-application questions: always answer **No**.
- Sponsorship: default **No** (Yes only if posting explicitly offers it, or form specifically names STEM OPT).
- Authorized to work: Yes.
- Expected salary: 75% of posted range (or $135K–$155K if unposted).

## How to Use
1. Read this file + `LOCKED_RULES.yaml` + `shared_config.yaml`.
2. Use the Bloomberg referral PDF as the density and framing reference.
3. Pick the modular base that best matches the JD.
4. Tailor top bullets for ATS keywords and vibe with the role.
5. Keep dates/employers/titles unchanged.
6. Log any added skills.
7. Adjust the blacklist in `shared_config.yaml` as needed (Auger is Sai-only).
