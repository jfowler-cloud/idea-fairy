# Idea Fairy — AI Assistant Context

## Project Overview

AI-powered idea management for tooling teams. Users submit pain points in plain English; agents enrich them into structured ideas; leadership sets KPIs and priority weights; the system auto-ranks the backlog.

## Mono-Repo Layout

```
idea-fairy/
├── apps/
│   ├── agents/                # Strands agents (Python 3.13+, uv)
│   │   ├── idea_enrichment/   # Lambda + Strands — enriches pain points on submission
│   │   │   ├── handler.py     # Lambda entry point (Step Functions invocation)
│   │   │   ├── agent.py       # Strands agent definition + system prompt
│   │   │   └── tools.py       # get_leadership_context(), save_enriched_idea()
│   │   ├── prioritization/    # AgentCore + Strands — scores + ranks all ideas
│   │   │   ├── handler.py     # AgentCore entry point with session isolation
│   │   │   ├── agent.py       # Strands agent definition for re-ranking
│   │   │   └── tools.py       # get_all_active_ideas(), score_idea_alignment(), update_idea_scores(), submit_ranking_results()
│   │   ├── shared/            # Pydantic config, DynamoDB helpers
│   │   │   ├── config.py      # AppConfig: table names, region, Bedrock models
│   │   │   └── db.py          # DynamoDB helper functions
│   │   ├── tests/
│   │   └── pyproject.toml
│   ├── functions/             # Lightweight Lambda handlers (Python 3.13+, uv)
│   │   ├── submit_idea/       # Validate input, create stub, start enrichment workflow
│   │   ├── get_comments/      # Ownership-enforced IdeaComments fetch
│   │   ├── update_idea/       # Admin status/notes/timeline/priority updates
│   │   ├── update_context/    # Save LeadershipContext, invoke prioritization agent
│   │   ├── notify/            # SES notifications on DynamoDB Stream status changes
│   │   ├── tests/
│   │   └── pyproject.toml
│   ├── infra/                 # CDK v2 TypeScript (Node 24+)
│   │   ├── bin/
│   │   │   └── idea-fairy.ts  # App bootstrap, reads config.json
│   │   ├── lib/
│   │   │   ├── database-stack.ts   # Cognito, DynamoDB tables, S3, CloudFront, alarms
│   │   │   ├── functions-stack.ts  # IAM roles, Lambda layers, Lambda functions
│   │   │   └── workflows-stack.ts  # Step Functions, Cognito identity pool role bindings
│   │   ├── test/
│   │   ├── layers/            # Lambda layers (shared + agents requirements)
│   │   └── package.json
│   └── web/                   # React 19 + Vite 7 + Cloudscape
│       ├── src/
│       │   ├── App.tsx        # Amplify auth wrapper, AppLayout, role-based nav
│       │   ├── main.tsx       # React entry point
│       │   ├── components/
│       │   │   ├── SubmitIdea.tsx        # Pain point textarea + Bedrock streaming
│       │   │   ├── MyIdeas.tsx           # User's personal idea dashboard
│       │   │   ├── AdminTable.tsx        # Cloudscape Table with useCollection sorting (exports IdeaDetail)
│       │   │   ├── LeadershipPortal.tsx  # KPI/initiative input, weight sliders
│       │   │   ├── ScoringHistory.tsx    # Prioritization run audit trail (exports RunDetail)
│       │   │   ├── RunDemo.tsx           # Demo seeding modal
│       │   │   └── ErrorBoundary.tsx     # Global error boundary wrapper
│       │   ├── config/amplify.ts  # Cognito + Bedrock AWS resource config from env
│       │   ├── utils/api.ts       # DynamoDB + Lambda SDK calls, typed
│       │   ├── __tests__/         # Vitest unit tests
│       │   └── test/              # Test setup + E2E stubs
│       ├── e2e/               # Playwright E2E tests (10 specs)
│       ├── .env.example       # Template for VITE_ environment variables
│       ├── vite.config.ts
│       ├── vitest.config.ts   # 90/85/90/90% coverage thresholds (lines/branches/functions/statements)
│       ├── playwright.config.ts
│       └── package.json
├── scripts/
│   ├── setup-env.sh           # Populate apps/web/.env from CloudFormation outputs
│   └── localstack-init/
│       └── setup.sh           # Create DynamoDB tables + SSM params for LocalStack
├── docs/images/               # README screenshots
├── .github/
│   ├── workflows/
│   │   ├── ci.yml             # CI: frontend, backend, agents, infra, security
│   │   └── deploy-prod.yml    # Manual prod deploy via OIDC (disabled)
│   └── dependabot.yml         # Weekly updates: npm, pip, GitHub Actions
├── config.json                # App config + deployment tier + PSP testCommands
├── docker-compose.yml         # LocalStack for local AWS simulation
├── dev.sh                     # Start frontend locally on :3000
├── deploy-frontend.sh         # Build + S3 sync + CloudFront invalidation
├── CLAUDE.md                  # This file
├── README.md
├── CHANGELOG.md
├── RUNBOOK.md                 # Incident response and troubleshooting
├── CONTRIBUTING.md
└── LICENSE                    # MIT
```

## Tech Stack

- **Frontend**: React 19, Vite 7, TypeScript 5.7, AWS Cloudscape, Amplify Authenticator
- **Backend**: Python 3.13+, uv, AWS Lambda (Graviton / ARM_64), Step Functions, aws-lambda-powertools
- **Agents**: Strands SDK (enrichment in Lambda, prioritization in AgentCore)
- **AI**: Claude via Amazon Bedrock (Haiku 4.5 / Sonnet 4.5 / Opus 4.5 depending on deployment tier)
- **Database**: DynamoDB — Ideas, LeadershipContext, IdeaComments, ScoringHistory
- **Auth**: Cognito User Pool + Identity Pool (3 groups: users, admins, leadership)
- **Infra**: CDK v2 TypeScript (aws-cdk ^2.1106.0)
- **Hosting**: S3 + CloudFront
- **Testing**: Vitest + Playwright (frontend), pytest + moto (backend), Jest (CDK)
- **Linting**: ruff (Python, line-length=120), TypeScript strict mode
- **Security**: npm audit, pip-audit, CodeQL
- **Local dev**: LocalStack via docker-compose

## Key Architecture Decisions

- Frontend calls DynamoDB + Lambda directly via Cognito identity pool credentials (no API Gateway)
- `priorityScore` is NOT a GSI sort key — fetch by StatusIndex, sort client-side with Cloudscape useCollection
- Enrichment is idempotent: `save_enriched_idea` uses `attribute_not_exists(enrichedAt)` condition
- `update_idea_scores` uses parallel `UpdateItem` via `ThreadPoolExecutor` (not BatchWriteItem — it doesn't support attribute updates)
- Re-ranking skips Step Functions — single AgentCore invocation, no branching needed
- `notify` Lambda filters status changes in-handler (DynamoDB Streams have no field-level filter patterns)
- `callerRole` derived from Lambda invocation context, not user-supplied body

## DynamoDB Tables

| Table | PK | SK | Key GSIs |
|-------|----|----|----------|
| Ideas | ideaId | — | SubmitterIndex (submitterId, createdAt), StatusIndex (status, createdAt) |
| LeadershipContext | contextId | — | — (supports versioning + CONFIG pointer) |
| IdeaComments | ideaId | commentId (ULID) | — |
| ScoringHistory | runId | — | TTL: 90 days |

## Deployment Tiers

Controlled via `deploymentTier` in `config.json`:

| Tier | Enrichment Model | Prioritization Model | Est. Cost |
|------|-----------------|---------------------|-----------|
| `testing` | Haiku 4.5 | Haiku 4.5 | ~$1/mo |
| `optimized` | Haiku 4.5 | Sonnet 4.5 | ~$3/mo |
| `premium` | Sonnet 4.5 | Opus 4.5 | ~$8/mo |

## Running Tests

```bash
# Agents — Python (uv + pytest + moto)
cd apps/agents && uv sync --all-extras && uv run pytest tests/ -v

# Functions — Python (uv + pytest + moto)
cd apps/functions && uv sync --all-extras && uv run pytest tests/ -v

# Frontend unit — TypeScript (Vitest)
cd apps/web && npm test

# Frontend coverage (90/85/90/90% threshold for lines/branches/functions/statements)
cd apps/web && npm run test:coverage

# E2E — Playwright (chromium, baseURL http://localhost:4173)
cd apps/web && npm run test:e2e

# CDK infrastructure — Jest
cd apps/infra && npm test

# CDK synth (validates CloudFormation output)
cd apps/infra && npx cdk synth
```

All AWS SDK calls are mocked via `moto` and `unittest.mock` — no live AWS resources needed for unit tests.

### Linting

```bash
# Python (ruff, line-length=120, target py313)
cd apps/agents && uv run ruff check .
cd apps/functions && uv run ruff check .

# TypeScript (strict mode via tsc)
cd apps/web && npx tsc --noEmit
```

## CI/CD

GitHub Actions (`.github/workflows/ci.yml`) runs on push/PR to `main`:

1. **frontend** — Node 22, `npm ci`, `tsc --noEmit`, `vitest --coverage`
2. **backend** — uv, `ruff check`, `pytest` (functions)
3. **agents** — uv, `ruff check`, `pytest` (agents)
4. **infrastructure** — Node 22, `cdk synth`, Jest
5. **security** — `npm audit`, `pip-audit` (functions + agents), CodeQL (JS + Python)

Dependabot runs weekly for npm, pip, and GitHub Actions (5 max PRs each).

## Local Development

### With deployed AWS backend
```bash
cd apps/infra && npm run deploy          # Deploy all stacks
cd ../.. && ./scripts/setup-env.sh       # Populate apps/web/.env from CloudFormation
./dev.sh                                 # Start frontend on http://localhost:3000
```

### With LocalStack (offline)
```bash
docker-compose up -d                     # Start LocalStack (DynamoDB, S3, SES, etc.)
# LocalStack auto-creates tables via scripts/localstack-init/setup.sh
```

### Frontend build for production
```bash
./deploy-frontend.sh                     # Build + S3 sync + CloudFront invalidation
```

## CDK Deploy Order

`database → functions → workflows` (dependency-ordered via CDK)

Tier-specific deploys:
```bash
cd apps/infra
npm run deploy              # Uses config.json deploymentTier
npm run deploy:testing      # Force testing tier
npm run deploy:optimized    # Force optimized tier
npm run deploy:premium      # Force premium tier
```

## Cognito Groups & Permissions

- **users** — submit ideas, view own ideas + comments, invoke `submit_idea` + `get_comments`, Bedrock InvokeModel
- **admins** — full Ideas/Comments/ScoringHistory read/write, invoke `update_idea`, Bedrock
- **leadership** — full LeadershipContext access, Ideas + ScoringHistory read, invoke `update_context`

## UI Theme

Dark mode default (localStorage persisted, toggle in TopNav). Red accent Cloudscape theme — CSS variable overrides in `apps/web/src/index.css`. Primary: `#e8001c`.

### UI Polish Features
- **CSS custom properties**: `:root` dark/light tokens with `if-` prefix
- **Toast notifications**: Flashbar-based, auto-dismiss 5s
- **Keyboard shortcuts**: Ctrl+K focus filter, Esc close split panel
- **Empty state illustrations**: `.empty-state` CSS class
- **Responsive media queries**: Stack columns on mobile
- **Light mode polish**: Authenticator + TopNavigation theme-aware overrides
- **remark-gfm**: GFM table rendering in AdminTable
- **Markdown styles**: `.chat-markdown` CSS class for admin content rendering
- **Smooth theme transitions**: `.theme-transitioning` class

## PSP Integration

This project is monitored by the Project Status Portal. `config.json` contains `testCommands` that PSP's CodeBuild runner executes:

```json
{
  "agents": "cd apps/agents && uv run pytest tests/ --cov=. --cov-report=json -q",
  "backend": "cd apps/functions && uv run pytest tests/ --cov=. --cov-report=json -q",
  "frontend": "cd apps/web && npm run test:coverage",
  "e2e": "cd apps/web && npm run test:e2e"
}
```

## Key Conventions

- **Python**: ruff for linting (line-length=120, target py313), pydantic-settings for config, aws-lambda-powertools for Lambda boilerplate
- **TypeScript**: strict mode, ES2020 target (web), ES2022 target (infra/CommonJS)
- **Testing**: all tests must pass without live AWS — use moto for DynamoDB/SES/S3, unittest.mock for Bedrock/Lambda/SFN
- **E2E**: Playwright with auth/Bedrock stubs (see `apps/web/src/test/e2e-auth-stub.ts` and `e2e-bedrock-stub.ts`), built via `npm run build:e2e`
- **Environment vars**: frontend uses `VITE_` prefix, populated from CDK outputs via `scripts/setup-env.sh`
- **DynamoDB access patterns**: always use GSI names (SubmitterIndex, StatusIndex), never Scan
