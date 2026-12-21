# EarlySignal high-agency startup boards (added/promoted 2026-12-21)

Requested by Sai 2026-12-21 1:15 PM PT: "Common do try startups as well which want high agency".

Runtime source: `/workspace/h1b_system/data/poll_ready_boards.json` on the shared machine (not stored in this repo). All boards below are tier `priority_startup`, which is in the 3-minute fast group with Tier A.

Every board was checked live on 2026-12-21 against its public ATS API (Ashby posting-api, Greenhouse boards-api, Lever postings): HTTP 200 with at least one live job.

Excluded: defense/clearance companies (Anduril, Palantir, Shield AI, Skydio), blacklisted/hold companies (Auger, SipX, Slight Edge AI, RapidCrew, Salesforce, Coinbase, Chainguard), and `nonsponsor` tier boards.

## New boards (63)

| ATS | board_token | company | live jobs |
|---|---|---|---|
| ashby | linear | Linear | 33 |
| ashby | supabase | Supabase | 84 |
| ashby | sierra | Sierra | 192 |
| ashby | harvey | Harvey | 321 |
| ashby | railway | Railway | 7 |
| ashby | hex | Hex | 42 |
| ashby | writer | WRITER | 47 |
| ashby | coder | Coder | 23 |
| greenhouse | togetherai | Together AI | 81 |
| ashby | pika | Pika | 12 |
| ashby | suno | Suno | 45 |
| ashby | mintlify | Mintlify | 6 |
| ashby | speakeasy | Speakeasy | 5 |
| ashby | e2b | E2B | 19 |
| ashby | resend | Resend | 15 |
| ashby | workos | WorkOS | 27 |
| ashby | inngest | Inngest | 3 |
| ashby | materialize | Materialize | 5 |
| ashby | deepgram | Deepgram | 35 |
| greenhouse | assemblyai | AssemblyAI | 22 |
| ashby | rogo | Rogo | 98 |
| ashby | legora | Legora | 319 |
| ashby | attio | Attio | 23 |
| ashby | linkup | Linkup | 13 |
| ashby | n8n | n8n | 76 |
| ashby | rho | Rho | 48 |
| ashby | column | Column | 27 |
| ashby | unit | Unit | 1 |
| greenhouse | lithic | Lithic | 12 |
| ashby | campfire | Campfire | 42 |
| ashby | rillet | Rillet | 47 |
| ashby | fal-ai | fal | 55 |
| greenhouse | stackblitz | Bolt.new (StackBlitz) | 2 |
| ashby | gamma | Gamma | 18 |
| greenhouse | tailscale | Tailscale | 95 |
| greenhouse | grafanalabs | Grafana Labs | 105 |
| ashby | vanta | Vanta | 38 |
| ashby | whoop | Whoop | 73 |
| greenhouse | oura | Oura | 96 |
| ashby | ledger | Ledger | 13 |
| greenhouse | gleanwork | Glean | 113 |
| greenhouse | sourcegraph91 | Sourcegraph | 8 |
| ashby | convex-dev | Convex | 9 |
| ashby | hebbia-ai | Hebbia AI | 25 |
| ashby | braintrust | Braintrust | 40 |
| greenhouse | arizeai | Arize AI | 16 |
| ashby | reducto | Reducto | 39 |
| ashby | extend | Extend | 5 |
| ashby | letta | Letta | 4 |
| ashby | hedra | Hedra | 9 |
| ashby | dust | Dust | 29 |
| ashby | granola | Granola | 24 |
| ashby | thinkingmachines | Thinking Machines Lab | 53 |
| ashby | nousresearch | Nous Research | 12 |
| ashby | restate | Restate | 4 |
| ashby | nango | Nango | 2 |
| ashby | merge | Merge | 19 |
| ashby | codat | Codat | 7 |
| greenhouse | checkbook | Checkbook | 5 |
| ashby | meow | Meow | 12 |
| lever | angellist | AngelList | 32 |
| greenhouse | imbue | Imbue | 3 |
| ashby | lovable | Lovable | 78 |

## Promoted existing startup boards to priority_startup (37)

| ATS | board_token | company | previous tier |
|---|---|---|---|
| ashby | temporal | TEMPORAL TECHNOLOGIES INC | C |
| ashby | motherduck | MOTHERDUCK CORPORATION | rest |
| ashby | cerebras | CEREBRAS SYSTEMS INC. | rest |
| ashby | lumaai | LUMA AI INC | rest |
| greenhouse | snorkelai | SNORKEL AI, INC. | rest |
| ashby | baseten | BASETEN LABS INC | rest |
| greenhouse | labelbox | LABELBOX, INC. | rest |
| ashby | perplexity | PERPLEXITY AI, INC. | rest |
| ashby | decagon | DECAGON AI INC | rest |
| greenhouse | mercury | MERCURY TECHNOLOGIES INC | rest |
| ashby | langchain | LANGCHAIN INC | rest |
| greenhouse | heygen | HEYGEN TECHNOLOGY INC | rest |
| ashby | cartesia | CARTESIA AI INC | rest |
| ashby | airbyte | AIRBYTE INC | rest |
| ashby | character | CHARACTER TECHNOLOGIES INC DBA CHA | rest |
| ashby | clickhouse | CLICKHOUSE INC | rest |
| ashby | moderntreasury | MODERN TREASURY CORPORATION | rest |
| ashby | pinecone | PINECONE SYSTEMS INC | rest |
| ashby | hyperbolic | HYPERBOLIC LABS INC | rest |
| greenhouse | descript | DESCRIPT INC. | rest |
| ashby | llamaindex | LLAMAINDEX INC | rest |
| ashby | hightouch | CARRY TECHNOLOGIES, INC. DBA HIGHTOUCH | rest |
| greenhouse | youcom | SUSEA INC DBA YOU COM | rest |
| ashby | claylabs | CLAY LABS INC | rest |
| ashby | numeric | NUMERIC TECHNOLOGIES INC | rest |
| ashby | astronomer | ASTRONOMER INC | rest |
| ashby | tabs | TABS PLATFORM INC | rest |
| ashby | elevenlabs | ELEVEN LABS INC | rest |
| ashby | primeintellect | PRIME INTELLECT INC | C |
| greenhouse | launchdarkly | LAUNCHDARKLY | C |
| greenhouse | lightningai | LIGHTNING AI INC | C |
| ashby | sesame | SESAME AI, INC. | C |
| ashby | runpod | RUNPOD INC | C |
| ashby | cohere | COHERE US, INC. | C |
| ashby | lambda | LAMBDA, INC. | C |
| ashby | render | RENDER SERVICES, INC. | C |
| ashby | mercor | MERCOR IO CORPORATION | us_software |

## Title gate

`earlysignal/filters.yaml` `title_phrases` now includes `founding engineer`, so IC "Founding Engineer" titles pass. Level rejects (Staff/Manager/Director/Intern/New Grad) and non-software rejects (iOS/Android/mobile, recruiter) still apply, and "Founding Forward Deployed Engineer" still fails as FDE.
