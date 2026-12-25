# Resume experience bank

Version 1.0. Updated 2026-12-25 08:25 CT.

All JobBots resume creation and tailoring must load this file as the sole source of truth for roles, stories, metrics, approved skills, and do-not-claim exclusions.

Canonical file: `/workspace/h1b_system/resume_context.yaml`. This page is the human-readable mirror.

## Candidate

- Name: Sai Sharan Karam
- Location: Seattle, WA (open to relocation)
- LinkedIn: https://www.linkedin.com/in/saisharankaram
- Resume email: saikaram2008@gmail.com
- GitHub: https://github.com/sharanreddy799
- Portfolio: https://saisharankaram-github-io.vercel.app
- Phone: omitted on purpose. Do not add it to this bank or to GitHub.
- Blacklist: Auger is Sai's personal application blacklist. Never apply to Auger. Auger experience always stays on the resume.

## Tailoring rules

- Bullet formula: Google XYZ: Accomplished [X] as measured by [Y] by doing [Z]. Order may flex. Outcome, a measure, and the how/tech are all required. Plain verbs, varied openings, one line or at most about two lines. No em dashes. No AI buzzwords (leveraged, spearheaded, cutting-edge, seamless, robust, dynamic, synergy, utilize, passionate, innovative, fostering, delve).
- STAR usage: Each story stores Situation, Task, Action, and Result. Tailor by selecting the stories whose tags match the JD, then rewrite only the xyz_bullets. Do not add facts that are not in the story, an approved metric, or an allowed JD expansion.
- Layout: Fill at least one full page to the bottom margin. No large white space. A half-empty page fails and must be regenerated. About 7-8 Auger bullets, 3 Quadrant bullets, 4-5 Infor bullets, plus Projects and categorized Skills.
- Specificity: Bullets must name concrete technologies, the system or feature built, and the scale or result.
- Summary: A concise 2-3 line summary matched to the target role is used on tailored resumes. For SDE I, use a shorter hands-on backend/data summary. Include high ownership. Do not mention visa status.
- Auger: Auger was a startup. Frame Auger bullets as 0-to-1 builder and owner work: designed, built, shipped, owned. At most one Auger bullet may be an improvement story, and only about something he built. Do not lead Auger bullets with Cut, Reduced, Lowered, or Trimmed.
- Infor: Infor is a large enterprise. Optimization and latency framing is welcome.
- Locked facts: Employers, titles, dates, degrees, years of experience, certifications, invented projects, and core languages stay locked.
- Implied details: JD-relevant implementation details implied by real work may be added inside an experience story. Example from SHARED_RULES: Auger ML infrastructure may be expanded with OAuth/OIDC, RBAC/security groups, Azure AD groups, managed identities, and Key Vault access policies. Pick only 3-5 JD-relevant details per role.
- Same zone: Adjacent mainstream SDE tech may be added only inside an Experience bullet that tells the problem, what was built, and the result. A skills-line mention alone is not enough. Log additions in /workspace/job-tracker/added_skills_log.csv.
- Stack or level mismatch: Do not auto-skip a role solely for stack or level mismatch when Sai passes the JD requirements. Tailor the resume to the required stack using verified stories and skills. Never add a required tool from do_not_claim.
- Metrics: Prefer the approved verified metrics. Figures that appear on base v5 but are not in the approved list are stored as source_resume_estimate. Do not invent a new number. A 2026-12-02 rule allows estimated metrics when the bullet stays semantically true; this bank still does not add numbers that are absent from sources.
- Applying: Never mention AI-assisted applying, auto-apply, or that an application was done by AI.
- Mentoring: When a JD asks about mentoring, leadership, or onboarding, include one concise Auger bullet: mentored 6 engineers through the agentic framework, data platforms, and Auger systems with detailed product walkthroughs, so they worked on assigned tasks from day 2.
- Snowflake: Snowflake and Snowflake RAG are true Auger experience. When a JD asks for Snowflake, RAG, or data warehousing, add the Snowflake RAG Auger story and list Snowflake / Snowflake RAG in skills.
- Leadership: Auger was run by ex-Amazon leaders. Amazon-style leadership principles fit referral notes and summaries when the company values them. Do not invent Amazon employment.
- Conversion: Auger subtitle on base v5: Contractor May-Nov 2025; Full-time Dec 2025-Aug 2026. This is the verified contractor-to-full-time conversion. Keep it as the subtitle, not as a new employer.

## Approved skills

- **languages:** Java, Python, TypeScript, JavaScript, SQL, PL/SQL, Scala
- **backend and apis:** Spring Boot, Java EE, Microservices, REST APIs, OpenAPI/Swagger, OAuth, OIDC, API authentication, rate limiting, caching, retry logic, distributed systems
- **frontend:** React, TypeScript, Next.js, JavaScript, HTML/CSS
- **data and messaging:** Microsoft Fabric, Azure Fabric, Delta Lake, Spark, PySpark, PostgreSQL, Snowflake, Snowflake RAG, medallion architecture, Kafka, Amazon SQS, Azure Service Bus, Elasticsearch
- **cloud and devops:** Azure, Azure Machine Learning, MLflow, Azure Key Vault, Terraform, Azure DevOps, CI/CD, Docker, Datadog, private endpoints, VNets
- **ai and agents:** Claude Code, Cursor, Python supply-chain AI agents, prompt caching, batched LLM calls, token caps, LLM and Azure AI APIs, multi-agent orchestration, human-in-the-loop review, Grok Bot
- **testing:** TDD, automated testing, JUnit

- Note: AWS on resumes is limited to confirmed Amazon SQS work at Infor unless a later verified source adds another AWS service.
- Note: Node.js appears in the modular bullet bank for infrastructure packages and REST API Gateway contracts. It is not on base v5 skills. Use only when tailoring from that verified modular bullet, and do not treat it as a core language.
- Note: C++ is on base v4 skills and is not on base v5. Do not add C++.
- Note: Angular and MCP appear on base v5 but are on the do-not-claim list for this bank. See do_not_claim and open_confirmations.

## Do not claim

Go, Kotlin, C#, Rust, MCP, LangChain, Angular, Dagster

Never add these employers: Ventois, DRDO, Wedigma.

- angular: Base v5 still lists Angular in Skills (Backend) and in the Infor bullet: Delivered the Java EE and SQL services behind the Angular and TypeScript OneView UI. This bank follows the do-not-claim list and does not treat Angular as an approved skill. Confirm whether Angular may stay because it is on the locked base.
- mcp: Base v5 still lists Model Context Protocol (MCP) in the Multi-Agent Job Search Automation project title and in Skills (Workflow and Agents). Repo docs/RESUME_RULES.md says MCP is allowed when grounded in real work. This bank follows the do-not-claim list. Confirm which rule wins.
- langchain: Base v4 and the modular bullet bank mention LangChain. SHARED_RULES (2026-12-07) says no LangChain anywhere. Base v5 does not list LangChain.
- Go, Kotlin, C#, and Ruby may be adjacent stacks for whether to apply. They must not be written on the resume as Sai's experience.

## Education

- Troy University, Master of Computer Science, Network and Information Security, Aug 2022 - May 2024
- Osmania University, Bachelor of Engineering - Computer Science, Aug 2015 - May 2019
- Certification: Deep Learning Generative AI with LLMs (Sep 2024)

## Locked dates

- auger: May 2025 - Aug 2026
- quadrant: Oct 2024 - Apr 2025
- infor: Jul 2019 - Aug 2022
- Dates, employers, titles, and degrees must match base v5 and SHARED_RULES. Bullets may change; dates never. Never fold Quadrant into Auger.

## Roles

## Software Development Engineer, Auger Inc., Bellevue, Washington

- Dates: May 2025 - Aug 2026
- Subtitle: Startup. Contractor May-Nov 2025; Full-time Dec 2025-Aug 2026
- Framing: 0-to-1 builder and owner: designed, built, shipped, owned. At most one improvement story.

### End-to-end feature ownership

- id: `auger_feature_ownership`
- tags: fullstack, java, spring_boot, react, typescript, ownership
- Situation: Auger product features needed one owner from requirements through backend and UI.
- Task: Own features end to end through production.
- Action: Took requirements and API design through Java/Spring Boot backend services and a TypeScript/React UI to production.
- Result: Features reached production under one owner.
- Metrics: none recorded
- XYZ bullets:
  - Owned features end to end, from requirements and API design through Java/Spring Boot backend services and TypeScript/React UI to production
- Allowed JD expansions: REST API design; React; TypeScript
- Source: base v4

### Production REST APIs with auth, rate limiting, caching, and retries

- id: `auger_rest_apis`
- tags: backend, java, spring_boot, rest, oauth, oidc
- Situation: Internal users needed production REST APIs they could onboard to without manual support.
- Task: Build the production REST APIs and their authentication and resilience behavior.
- Action: Built the production REST APIs in Java and Spring Boot with authentication, rate limiting, caching, and retry logic. Base v5 names OAuth/OIDC on this API work.
- Result: Internal users could onboard without manual support. Base v5 says 10+ internal teams onboarded on their own.
- Metrics:
  - 10+ internal teams onboarded on their own (source_resume_estimate)
  - support tickets fell ~50% (source_resume_estimate)
  - p95 latency dropped 25% (source_resume_estimate)
- XYZ bullets:
  - Designed authentication, rate limiting, caching, and retry logic for production REST APIs so internal users could onboard without manual support
  - Built the production REST APIs in Java and Spring Boot with OAuth/OIDC auth, rate limiting, caching and retry logic, so 10+ internal teams onboarded on their own, support tickets fell ~50% and p95 latency dropped 25%
- Allowed JD expansions: OAuth/OIDC; OpenAPI contracts
- Source: base v4 and base v5
- Needs confirmation:
  - The 10+ teams, ~50% ticket, and 25% p95 figures are on base v5 but are not in the approved-metrics list.

### Service-to-service OAuth/OIDC and OpenAPI contracts

- id: `auger_service_auth`
- tags: backend, oauth, oidc, openapi, security
- Situation: Services at Auger needed authenticated service-to-service communication and shared contracts.
- Task: Secure service-to-service calls and share versioned API contracts.
- Action: Secured service-to-service communication with OAuth/OIDC over private networking and shared versioned OpenAPI contracts across teams.
- Result: Teams shared versioned OpenAPI contracts.
- Metrics: none recorded
- XYZ bullets:
  - Secured service-to-service communication with OAuth/OIDC over private networking and shared versioned OpenAPI contracts across teams
- Allowed JD expansions: RBAC/security groups; Azure AD groups; managed identities; Key Vault access policies
- Source: base v4

### Medallion pipelines on Microsoft Fabric

- id: `auger_medallion_fabric`
- tags: data_platform, microsoft_fabric, azure_fabric, pyspark, sql, medallion
- Situation: Auger needed source data brought into Microsoft Fabric and turned into curated datasets.
- Task: Build and own the ingestion pipelines and connectors.
- Action: Built 6 medallion-architecture pipelines and ingestion connectors on Microsoft Fabric with Python, PySpark, SQL, and Spark.
- Result: Produced about 24 curated datasets across L1-L5, processing about 900 million records per week.
- Metrics:
  - 6 medallion-architecture pipelines (approved_verified)
  - ~900 million records per week (approved_verified)
  - ~24 curated datasets (L1-L5) (approved_verified)
- XYZ bullets:
  - Produced about 24 curated datasets across L1-L5, processing about 900 million records per week, by building 6 medallion-architecture pipelines and ingestion connectors on Microsoft Fabric with Python, PySpark, SQL, and Spark
  - Built data pipelines and ingestion connectors that brought source data into a Microsoft Fabric data platform, owning acquisition end to end
- Allowed JD expansions: Delta Lake; Azure Fabric
- Source: metrics default 2026-11-12 and approved metrics; base v4 ingestion wording

### Fabric pipelines landing daily source data

- id: `auger_fabric_daily_pipelines`
- tags: data_platform, python, pyspark, sql, delta_lake, microsoft_fabric
- Situation: Downstream teams needed same-day data from multiple source systems.
- Task: Build the pipelines and connectors that land source data in Delta Lake on Microsoft Fabric.
- Action: Built the Python, PySpark, and SQL pipelines and connectors into Delta Lake tables on Microsoft Fabric.
- Result: Downstream teams worked from same-day data.
- Metrics:
  - 10M+ rows/day from 8+ source systems (source_resume_estimate)
- XYZ bullets:
  - Built the Python, PySpark and SQL pipelines and connectors that land 10M+ rows/day from 8+ source systems into Delta Lake tables on Microsoft Fabric, so downstream teams worked from same-day data
- Allowed JD expansions: Delta Lake
- Source: base v5
- Needs confirmation:
  - 10M+ rows/day and 8+ source systems are on base v5 and are not in the approved-metrics list. Do not replace the approved ~900M records/week figure with this one.

### Spark and Scala data-quality checks

- id: `auger_data_quality`
- tags: data_quality, spark, scala, react, datadog
- Situation: Large tables needed on-demand data-quality checks that people could see.
- Task: Run data-quality checks and surface the results.
- Action: Wrote Spark and Scala data-quality checks, surfaced results in a React UI, and wired Datadog metrics, traces, and alerts. Also migrated data-quality rules between databases using feature flags and safe retries.
- Result: Base v5 says bad data showed up in under 1 hour instead of days.
- Metrics:
  - 100M+ row tables (source_resume_estimate)
  - bad data showed up in under 1 hour instead of days (source_resume_estimate)
- XYZ bullets:
  - Ran on-demand data-quality checks with Spark and Scala on large tables, surfaced results in React, and migrated data-quality rules between databases using feature flags and safe retries
  - Wrote Spark and Scala data-quality checks on 100M+ row tables, surfaced results in a React UI, and wired Datadog metrics, traces and alerts to them, so bad data showed up in under 1 hour instead of days
- Allowed JD expansions: PostgreSQL; feature flags
- Source: base v4 and base v5

### Azure Machine Learning and MLflow on Fabric

- id: `auger_azure_ml`
- tags: azure_ml, mlflow, microsoft_fabric, ml_infrastructure
- Situation: Data scientists needed Azure Machine Learning workspaces and a model registry on Fabric.
- Task: Set up Azure Machine Learning on the Fabric platform.
- Action: Set up Azure Machine Learning workspaces, compute, and an MLflow model registry on Fabric. Base v5 places this behind private endpoints.
- Result: Data scientists could version and run models. Base v5 says 5+ data scientists tracked 20+ model versions from one place.
- Metrics:
  - 5+ data scientists (source_resume_estimate)
  - 20+ model versions (source_resume_estimate)
- XYZ bullets:
  - Integrated Azure Machine Learning into the Fabric platform, setting up workspaces, compute, and an MLflow registry so data scientists could version and run models
  - Set up Azure Machine Learning workspaces, compute and an MLflow model registry on Fabric behind private endpoints, so 5+ data scientists tracked 20+ model versions and ran them from one place
- Allowed JD expansions: OAuth/OIDC; RBAC/security groups; Azure AD groups; managed identities; Key Vault access policies; private endpoints
- Source: base v4 and base v5
- Needs confirmation:
  - SHARED_RULES has an older NDA line: no ML platform framing, no internal project names, record counts or metrics. Later approved metrics and base v5 use record counts and Azure Machine Learning wording. Confirm the NDA line is superseded before adding internal project names.

### Azure infrastructure with Terraform and Azure DevOps

- id: `auger_terraform`
- tags: terraform, azure, azure_devops, iac, platform
- Situation: Auger environments needed provisioned Azure infrastructure and a simpler publishing path.
- Task: Provision Azure infrastructure and consolidate publishing pipelines.
- Action: Provisioned Azure resources with Terraform, including VNets, private endpoints, and Key Vault, and consolidated publishing into Azure DevOps pipelines.
- Result: Base v4 says publishing was consolidated into one Azure DevOps pipeline. Base v5 says environments stood up in hours instead of days.
- Metrics:
  - 20+ Azure resources (source_resume_estimate)
  - 3 Azure DevOps pipelines merged into one (source_resume_estimate)
  - deploys dropped from ~1 hour to ~15 minutes (source_resume_estimate)
- XYZ bullets:
  - Provisioned Azure infrastructure with Terraform (VNets, private endpoints, Key Vault, Storage, container registries) and consolidated publishing into one Azure DevOps pipeline
  - Provisioned 20+ Azure resources with Terraform (VNets, private endpoints, Key Vault) and merged 3 Azure DevOps pipelines into one, so environments stood up in hours instead of days and deploys dropped from ~1 hour to ~15 minutes
- Allowed JD expansions: private endpoints; Key Vault
- Source: base v4 and base v5
- Needs confirmation:
  - The deploy-time drop is an improvement result. If this bullet is used, it counts toward the one allowed Auger improvement story unless the on-call bullet is omitted.

### Supply-chain AI agents in Python

- id: `auger_ai_agents`
- tags: ai_agents, python, llm, claude_code, cursor
- Situation: Auger shipped supply-chain AI agents in Python.
- Task: Build and ship the supply-chain AI agents.
- Action: Shipped supply-chain AI agents in Python with prompt caching, batched LLM calls, and token caps, using Claude Code and Cursor with line-by-line review.
- Result: Base v5 says features shipped ~30% faster, with automated tests at ~80% coverage.
- Metrics:
  - ~80% coverage (source_resume_estimate)
  - features shipped ~30% faster (source_resume_estimate)
- XYZ bullets:
  - Shipped supply-chain AI agents in Python with prompt caching, batched LLM calls and token caps, using Claude Code and Cursor with line-by-line review and automated tests at ~80% coverage, so features shipped ~30% faster
- Allowed JD expansions: Snowflake RAG when the JD asks for Snowflake or RAG
- Source: base v5
- Needs confirmation:
  - Do not add LangChain to this story.

### Snowflake RAG at Auger

- id: `auger_snowflake_rag`
- tags: snowflake, snowflake_rag, rag, data_warehousing, llm
- Situation: Teams needed LLM answers grounded in internal supply-chain data.
- Task: Build retrieval workflows over that internal data.
- Action: Built Snowflake RAG retrieval workflows over internal supply-chain data at Auger, grounding LLM responses in curated SQL and document context.
- Result: Teams queried operational records with fewer hallucinations.
- Metrics: none recorded
- XYZ bullets:
  - Built Snowflake RAG retrieval workflows over internal supply-chain data at Auger, grounding LLM responses in curated SQL and document context so teams queried operational records with fewer hallucinations
- Allowed JD expansions: Snowflake; Snowflake RAG
- Source: Concentrix Applied AI v5 2026-12-22; Sai confirmed Snowflake and Snowflake RAG at Auger on 2026-12-22

### Mentored 6 engineers

- id: `auger_mentoring`
- tags: mentoring, leadership, onboarding, agentic_framework
- Situation: Engineers joining Auger needed to learn the agentic framework, data platforms, and Auger systems.
- Task: Ramp those engineers so they could work on assigned tasks.
- Action: Mentored 6 engineers through detailed walkthroughs of the agentic framework, data platforms, and Auger systems.
- Result: They were working on assigned tasks by day 2.
- Metrics:
  - mentored 6 engineers (approved_verified)
  - working on assigned tasks by day 2 (approved_verified)
- XYZ bullets:
  - Mentored 6 engineers through detailed walkthroughs of the agentic framework, data platforms and Auger systems, so they were working on assigned tasks by day 2
- Source: base v5; Sai confirmed 2026-12-07

### On-call debugging with Cursor and Claude Code agents

- id: `auger_oncall_debugging`
- tags: on_call, cursor, claude_code, improvement
- Situation: On-call incident debugging at Auger took longer than the team wanted.
- Task: Improve debugging for on-call incidents on work he built.
- Action: Committed custom Cursor and Claude Code agents with build-and-debug context, later adopted by the team, and added automated testing and Datadog monitoring.
- Result: On-call incident debugging time was reduced 60%.
- Metrics:
  - 60% faster on-call debugging (approved_verified)
- XYZ bullets:
  - Reduced on-call incident debugging time 60% by committing custom Cursor and Claude Code agents with build-and-debug context, later adopted by the team; added automated testing and Datadog monitoring, covered on-call, and mentored junior engineers
- Source: metrics default 2026-11-12
- Needs confirmation:
  - This is the one Auger improvement story. The metrics-default wording also says LangChain was used; that word is omitted here because LangChain is do-not-claim. The metrics-default file itself says Cursor and Claude Code, not LangChain.

### Two proofs of concept

- id: `auger_two_pocs`
- tags: poc, azure_ai, llm, java
- Situation: Stakeholders needed working prototypes that combined Azure AI/ML services, LLM agents, and Java microservices.
- Task: Help deliver proofs of concept stakeholders could evaluate.
- Action: Helped deliver 2 proofs of concept combining Azure AI/ML services, LLM agents, and Java microservices into working end-to-end prototypes.
- Result: Stakeholders could evaluate the prototypes.
- Metrics:
  - 2 POCs (approved_verified)
- XYZ bullets:
  - Helped deliver 2 proofs of concept combining Azure AI/ML services, LLM agents and Java microservices into working end-to-end prototypes stakeholders could evaluate
- Source: approved metric 2 POCs; wording from /workspace/job-tracker/resumes/modular/bullet_bank.yaml au-poc
- Needs confirmation:
  - Base v5 does not include the 2 POCs bullet. Quadrant's 4 AI proofs of concept are a separate role and must not be merged into this Auger metric.

## Software Engineer, Quadrant

- Dates: Oct 2024 - Apr 2025
- Framing: Separate entry from Auger. Azure AI proofs of concept and requirements discovery.

### Azure AI proofs of concept

- id: `quadrant_ai_pocs`
- tags: ai, python, azure, llm, poc
- Situation: Internal teams had open-ended AI ideas that needed working demos.
- Task: Build AI proofs of concept on Microsoft Azure.
- Action: Built AI proofs of concept in Python on Microsoft Azure, wiring LLM and Azure AI service APIs into working demos.
- Result: Internal teams could evaluate the demos. Base v5 says 2 of 4 advanced to further evaluation.
- Metrics:
  - 4 AI proofs of concept (source_resume_estimate)
  - ~2 weeks each (source_resume_estimate)
  - 2 of the 4 advanced to further evaluation (source_resume_estimate)
- XYZ bullets:
  - Built AI proofs of concept on Microsoft Azure in Python with LLMs and Azure AI services, turning open-ended ideas into working demos internal teams could evaluate
  - Built 4 AI proofs of concept in ~2 weeks each in Python on Microsoft Azure, wiring LLM and Azure AI service APIs into working demos, and 2 of the 4 advanced to further evaluation
- Allowed JD expansions: Azure AI Foundry, which appears on the modular Quadrant bullet
- Source: base v4 and base v5
- Needs confirmation:
  - Do not describe the client as Microsoft unless Sai confirms that wording. Older LinkedIn text said AI POC projects for a Microsoft client; base v5 says internal teams.

### Requirements discovery

- id: `quadrant_requirements`
- tags: requirements, discovery, stakeholders
- Situation: Each proof of concept had to match real constraints and architecture.
- Task: Gather requirements before each build.
- Action: Ran requirements discovery with internal teams.
- Result: Demos fit their constraints. Base v5 says 3+ internal teams.
- Metrics:
  - 3+ internal teams (source_resume_estimate)
- XYZ bullets:
  - Led requirements discovery with internal teams so each proof of concept matched real constraints and architecture
  - Ran requirements discovery with 3+ internal teams before each build, so all 4 demos fit their constraints
- Source: base v4 and base v5

### Scoring demo LLM output

- id: `quadrant_scoring`
- tags: evaluation, llm
- Situation: Demos needed a way to judge LLM output against the requesting team's samples.
- Task: Score each demo's LLM output.
- Action: Scored each demo's LLM output on the requesting team's sample inputs.
- Result: Base v5 says the 2 that advanced won on results.
- Metrics: none recorded
- XYZ bullets:
  - Scored each demo's LLM output on the requesting team's sample inputs, so the 2 that advanced won on results
- Source: base v5

## Software Engineer, Associate, Infor, India

- Dates: Jul 2019 - Aug 2022
- Framing: Optimization and latency framing is welcome.

### Infor ION integration microservices

- id: `infor_erp_integrations`
- tags: java_ee, microservices, erp, pl_sql, xml
- Situation: ERP systems needed to exchange data without manual file transfers.
- Task: Build the integration services.
- Action: Built Infor ION integration flows as Java EE microservices with XML and PL/SQL.
- Result: On-premises and cloud ERP systems exchanged data. Base v5 says this replaced manual file transfers.
- Metrics:
  - 10+ Infor ION integration flows (source_resume_estimate)
  - 8+ on-premises and cloud ERP systems (source_resume_estimate)
- XYZ bullets:
  - Built Infor ION integration microservices in Java EE (XML, PL/SQL) that moved ERP data reliably between on-premises and cloud systems
  - Built 10+ Infor ION integration flows as Java EE microservices with XML and PL/SQL, so 8+ on-premises and cloud ERP systems exchanged data automatically instead of through manual file transfers
- Allowed JD expansions: Oracle databases, confirmed at Infor on 2026-12-08 in the earlier experience bank
- Source: base v4 and base v5

### High-throughput ERP messaging

- id: `infor_messaging`
- tags: kafka, amazon_sqs, azure_service_bus, messaging, optimization
- Situation: ERP messaging had to move between on-premises and cloud systems at high throughput.
- Task: Keep high-throughput ERP messaging reliable.
- Action: Wired Amazon SQS, Azure Service Bus, and Kafka with batched asynchronous messaging.
- Result: Sustained 30K ERP messages/sec.
- Metrics:
  - 30K ERP messages/sec (approved_verified)
  - 99.9%+ delivery success (source_resume_estimate)
  - failed messages cut ~40% (source_resume_estimate)
- XYZ bullets:
  - Sustained 30K ERP messages/sec across on-premises and cloud by wiring Amazon SQS, Azure Service Bus and Kafka with batched asynchronous messaging
  - Reached 99.9%+ delivery success and cut failed messages ~40% at 30K ERP messages/sec, by batching asynchronous publishers over Kafka, Amazon SQS and Azure Service Bus
- Source: base v4 and base v5

### OneView data-retrieval latency

- id: `infor_search_latency`
- tags: elasticsearch, java_ee, latency, optimization
- Situation: OneView data retrieval was slowed by requests through the Java EE services and Elasticsearch queries.
- Task: Reduce data-retrieval latency.
- Action: Traced slow requests through the Java EE services and tightened the Elasticsearch queries behind them.
- Result: Cut OneView data-retrieval latency by 15%.
- Metrics:
  - 15% latency improvement (approved_verified)
- XYZ bullets:
  - Cut Infor ION OneView data-retrieval latency by 15% by tracing slow requests through the Java EE services and tightening the Elasticsearch queries behind them
- Source: base v4 and base v5

### TDD test coverage

- id: `infor_tdd`
- tags: tdd, junit, testing
- Situation: ERP integration releases needed stable tests.
- Task: Keep integration releases stable with tests written ahead of each change.
- Action: Wrote JUnit unit and integration tests ahead of each change.
- Result: Held ~99.8% (99.798%) test coverage via TDD.
- Metrics:
  - ~99.8% (99.798%) test coverage via TDD (approved_verified)
- XYZ bullets:
  - Kept ERP integration releases stable with JUnit unit and integration tests written ahead of each change, holding ~99.8% coverage
- Source: approved metrics; wording recorded from SaiKaram_SWE_V6.tex in the earlier experience bank. Do not copy V6 dates.
- Needs confirmation:
  - This coverage bullet is not on base v5. Base v5 does not state 99.8% coverage.

### Services behind the OneView UI

- id: `infor_fullstack`
- tags: fullstack, java_ee, sql, typescript
- Situation: The OneView UI depended on Java EE and SQL services.
- Task: Deliver the backend services behind that UI.
- Action: Delivered the Java EE and SQL services behind the OneView UI, working across SQL, search, and the front end.
- Result: Base v5 says one engineer could ship a screen from query to front end.
- Metrics: none recorded
- XYZ bullets:
  - Delivered backend services powering the OneView UI, working across SQL, search and the front end
  - Delivered the Java EE and SQL services behind the TypeScript OneView UI, so one engineer could ship a screen from query to front end
- Allowed JD expansions: TypeScript
- Source: base v4 and base v5. Angular is omitted from the rewritten bullet because it is on the do-not-claim list.
- Needs confirmation:
  - Source bullets say Angular and TypeScript OneView UI. Confirm whether naming Angular as the existing UI is allowed, or whether it must stay omitted.

## Projects

## Multi-Agent Job Search Automation

- Technologies: Grok Bot, Tsenta, Python, ATS APIs, CSV/JSONL, Notion, Gmail
- Note: Base v5 also lists MCP in the project title. MCP is on do_not_claim for this bank until Sai confirms.

### Role-specific agents on Grok Bot

- id: `project_agent_orchestration`
- tags: multi_agent, grok_bot, orchestration
- Situation: The job search needed separate agents for coordination, polling, sponsors, careers mapping, applying, alerts, and email.
- Task: Orchestrate those agents from one rules source.
- Action: Orchestrated 8 role-specific agents on Grok Bot: JobOps coordinator, EarlySignal poller, SponsorList, CareersMapper, 2 apply lanes, alert subscriber, and email watcher.
- Result: Work moved through event-driven handoffs, with one rules file as source of truth. Base v5 also mentions cron routines.
- Metrics:
  - 8 role-specific agents (source_resume)
- XYZ bullets:
  - Orchestrate 8 role-specific agents on Grok Bot (JobOps coordinator, EarlySignal poller, SponsorList, CareersMapper, 2 apply lanes, alert subscriber, email watcher) via event-driven handoffs, cron routines and one rules file as source of truth
- Source: base v5
- Needs confirmation:
  - Sai later required the system to be event-driven and to drop scheduled pollers. Base v5 still says cron routines. Prefer event-driven wording for current-system bullets, and do not invent a replacement metric.

### Board polling and sponsor tiers

- id: `project_earlysignal_sponsors`
- tags: python, ats, sponsors
- Situation: New postings and sponsor data had to be collected across many ATS boards.
- Task: Build the poller and sponsor tiers.
- Action: Built the Python EarlySignal poller over ATS boards and H-1B sponsor tiers from USCIS and DOL data.
- Result: Postings were deduped by fingerprint, and careers pages were mapped to ATS.
- Metrics:
  - 1,800+ ATS boards (source_resume)
  - 30K+ postings in 3 weeks (source_resume)
  - 119K employers (source_resume)
  - 25.7K careers pages mapped to ATS (source_resume)
- XYZ bullets:
  - Built the Python EarlySignal poller over 1,800+ ATS boards (30K+ postings in 3 weeks, deduped by fingerprint) and H-1B sponsor tiers from USCIS and DOL data (119K employers, 25.7K careers pages mapped to ATS)
- Source: base v5

### Two apply lanes and dedupe

- id: `project_apply_lanes`
- tags: apply_lanes, dedupe, ats
- Situation: Applications had to be split by ATS without duplicate sends.
- Task: Split work across two apply lanes behind a lock and dedupe.
- Action: Split work by ATS across two apply lanes, with Greenhouse, Lever, and Ashby to ApplyEngine and Workday, iCIMS, and Oracle to Tsenta, behind a claims file lock and 60-day dedupe.
- Result: Applications were logged from one state.
- Metrics:
  - 2,600+ applications logged (source_resume)
- XYZ bullets:
  - Split work by ATS across two apply lanes (Greenhouse, Lever, Ashby to ApplyEngine; Workday, iCIMS, Oracle to Tsenta) behind a claims.jsonl file lock and 60-day dedupe, so 2,600+ applications were logged from one state
- Source: base v5

### Event-driven Supabase routing, priority queues, and lead UUID tracing

- id: `project_event_driven_supabase`
- tags: supabase, event_driven, webhooks, priority_queues, latency, lead_uuid
- Situation: New job rows and lane handoffs needed to wake the right worker without scheduled polling, and each lead needed a stable trace id.
- Task: Make intake, lane routing, and latency tracing event-driven and traceable.
- Action: Built event-driven Supabase triggers and pg_net webhooks, priority queues for TsentaBot and ApplyEngine, and lead UUID latency tracing.
- Result: A new unowned job can wake routing, and a queued lane item can wake the correct lane. Trace views record stage timestamps.
- Metrics: none recorded
- XYZ bullets:
  - Built event-driven Supabase triggers and pg_net webhooks, priority queues for the apply lanes, and lead UUID latency tracing so each lead can be followed from intake to application
- Allowed JD expansions: PostgreSQL; webhooks; queues
- Source: Verified system work recorded in this job-search setup on 2026-12-24 and 2026-12-25, including public.jobs lead_uuid, lane_priority_queue, and v_lead_trace. No new latency number is claimed here.
- Needs confirmation:
  - No approved numeric latency result is attached to the Supabase trigger, priority-queue, and lead UUID work. Do not reuse the older ~16 min median unless the bullet is about the earlier latency.py measurement.

### Posted-to-applied latency measurement

- id: `project_latency_measurement`
- tags: latency, observability
- Situation: Fresh postings needed a measured path from posting to detection to application.
- Task: Track that latency.
- Action: Tracked posted-to-detected-to-applied latency with latency.py and a 10-minute handoff SLA.
- Result: Fresh postings reached a ~16 min median detect-to-apply, with 71% under an hour.
- Metrics:
  - ~16 min median detect-to-apply (source_resume)
  - 71% under an hour (source_resume)
- XYZ bullets:
  - Tracked posted-to-detected-to-applied latency with latency.py and a 10-minute handoff SLA, so fresh postings reached a ~16 min median detect-to-apply, with 71% under an hour
- Source: base v5

### Human-in-the-loop review gate

- id: `project_review_gate`
- tags: review, resume_quality
- Situation: LLM-tailored resumes showed invented details.
- Task: Stop invented details before submit.
- Action: Added a human-in-the-loop review gate, plus 429 backoff and freshness buckets.
- Result: Invented details were blocked, and evergreen postings stopped skewing latency stats.
- Metrics:
  - 14 blocked (source_resume)
- XYZ bullets:
  - Added a human-in-the-loop review gate after LLM-tailored resumes showed invented details (14 blocked), plus 429 backoff and freshness buckets so evergreen postings stopped skewing latency stats
- Source: base v5

### Tsenta apply platform integration

- id: `project_tsenta_integration`
- tags: tsenta, integrations
- Situation: Custom-resume applies, approval gates, held cases, and reapplies needed an integration.
- Task: Integrate the Tsenta auto-apply platform and related connectors.
- Action: Integrated Tsenta for custom-resume applies, approval gates, held/refunded cases, and reapplies, plus connectors for Gmail, Notion, Google Calendar, and Todoist.
- Result: Those apply and connector flows were available to the system.
- Metrics: none recorded
- XYZ bullets:
  - Integrated the Tsenta auto-apply platform for custom-resume applies, approval gates, held/refunded cases and reapplies, plus connectors for Gmail, Notion, Google Calendar and Todoist
- Source: base v5, with MCP omitted because MCP is on the do-not-claim list
- Needs confirmation:
  - Base v5 names this integration as the Model Context Protocol (MCP) server and MCP connectors. Confirm whether MCP may be named.

## Personal Portfolio

- Technologies: Next.js, React, TypeScript, PostgreSQL, Vercel

### Next.js portfolio

- id: `project_portfolio_site`
- tags: fullstack, nextjs, react, postgresql
- Situation: Inquiries needed to be saved and answered.
- Task: Build a portfolio site that stores inquiries.
- Action: Built a Next.js portfolio on Vercel with PostgreSQL and email chains.
- Result: Every inquiry is saved and answered.
- Metrics: none recorded
- XYZ bullets:
  - Built a Next.js portfolio on Vercel with PostgreSQL and email chains, so every inquiry is saved and answered
- Source: base v5

## Unified Replication Model Using Tree

- Technologies: Distributed Databases
- Publication: Published in ACR'24

### Tree-based replication model

- id: `project_acr24`
- tags: distributed_databases, publication
- Situation: Distributed databases needed a replication model for consistency and fault tolerance across replicas.
- Task: Formulate a unified replication model.
- Action: Formulated a unified, tree-based replication model for distributed databases.
- Result: The work was published in ACR'24. The bullet says the model was to improve data consistency and fault tolerance across replicas.
- Metrics: none recorded
- XYZ bullets:
  - Formulated a unified, tree-based replication model for distributed databases to improve data consistency and fault tolerance across replicas
- Source: base v4 projects. Not present on base v5. Repo docs/RESUME_RULES.md prefers the Springer ACR'24 publication over the personal portfolio when space is tight.
- Needs confirmation:
  - Confirm whether the ACR'24 project should appear on future v5 resumes. Base v5 replaced projects with the multi-agent system and the portfolio.

## Open confirmations

1. Quadrant dates: base v5, SHARED_RULES, Tsenta lockedDates, and repo docs/RESUME_RULES.md all lock Quadrant as Software Engineer, Oct 2024 - Apr 2025, separate from Auger. Older LinkedIn text listed Oct 2024 - Dec 2025 with AI POCs for a Microsoft client. A 2026-11-29 memory note says HR emails show Quadrant 2024-10-02 to 2025-12-31. Modular bullet bank also has dates_contract Oct 2024 - Jan 2025 marked CONFIRM. Use the locked Oct 2024 - Apr 2025 dates until Sai changes them.
2. Angular is on the do-not-claim list, but base v5 still lists Angular in Skills and in the Infor OneView bullet.
3. MCP is on the do-not-claim list, but base v5 still lists MCP on the multi-agent project and skills. Repo docs/RESUME_RULES.md says MCP is allowed when grounded in real work.
4. LangChain is do-not-claim and SHARED_RULES says no LangChain anywhere. It remains on base v4 and in the modular bullet bank.
5. Approved metrics are Auger: 6 medallion pipelines, ~900M records/week, ~24 curated datasets (L1-L5), 2 POCs, 60% faster on-call debugging, mentored 6 engineers. Infor: ~99.8% (99.798%) TDD coverage, 30K ERP messages/sec, 15% latency. Base v5 adds other figures labeled source_resume_estimate in this file.
6. The Dec 25 Tsenta profile adds figures that are not on base v5, including p95 under 200 ms, 12+ services, 200+ rules, and escaped defects ~40%. Those were not copied into this bank.
7. An older SHARED_RULES NDA line says no ML platform framing, no internal project names, record counts or metrics. Later rules and base v5 include Azure Machine Learning and record counts. Confirm the NDA line is superseded.
8. ACR'24 is on base v4 and preferred by repo resume rules when space is tight, but it is absent from base v5.
9. A separate file, /workspace/h1b_system/resume_experience_bank.yaml, was written earlier on 2026-12-25 and is referenced by shared_config resume_bank. It includes a phone number and lists LangChain, MCP, and Angular as verified skills. This resume_context.yaml is the STAR bank requested for future tailoring and omits the phone number.
