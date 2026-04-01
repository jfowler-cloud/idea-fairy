# Idea Fairy

AI-powered idea management for tooling teams. Users submit pain points in plain English; agents enrich them into structured ideas; leadership sets KPIs and priority weights; the system auto-ranks the backlog.

## Architecture Overview

See the interactive [Architecture Overview](docs/architecture.html) for a visual summary of agents, functions, infrastructure, and data flow.

![Architecture Overview](docs/images/architecture.png)

## How It Works

1. **User submits pain point** in plain English -> `submit_idea` Lambda creates stub, starts Step Functions enrichment workflow
2. **Enrichment Agent** (Lambda + Strands) generates title, description, category, effort, impact/urgency scores, initiative alignment tags. Uses `attribute_not_exists(enrichedAt)` for idempotency on SFN retries
3. **Leadership sets context** via Leadership Portal: KPIs, initiatives, priority weights (alignment/impact/effort/urgency, must sum to 1.0), planning window
4. **Prioritization Agent** (AgentCore + Strands) re-ranks all active ideas on context change or weekly schedule. Scores each idea's KPI alignment via a single Bedrock call, applies weighted formula, updates `priorityScore` on each idea via parallel `UpdateItem` (ThreadPoolExecutor)
5. **Admin table** sorts by composite `priorityScore` client-side (Cloudscape `useCollection`). Admin can update status, add notes, set timeline, override priority

## Quick Start

```bash
cd apps/infra && npm install && npm run deploy     # Deploy all stacks
cd ../.. && ./scripts/setup-env.sh                  # Populate apps/web/.env from CDK outputs
./dev.sh                                            # Frontend at http://localhost:3000
```

Create users in Cognito console, assign to groups: `users`, `admins`, `leadership`.

## Architecture

```
CloudFront + S3 (React 19 + Vite)
    |
Cognito Identity Pool (scoped IAM per role)
    |
    +-- DynamoDB (direct SDK from browser)
    +-- Lambda Functions (submit_idea, update_idea, update_context, get_comments, notify)
    +-- Step Functions (enrichment workflow only)
            |
    Lambda + Strands (Enrichment)     AgentCore + Strands (Prioritization)
            |                                |
        Bedrock (Claude)              EventBridge Scheduler (weekly)
            |
    DynamoDB Streams -> notify Lambda -> SES (email on status change)
```

No API Gateway -- frontend calls DynamoDB + Lambda directly via Cognito identity pool credentials.

## DynamoDB Tables

| Table | PK | SK | Key GSIs | Notes |
|-------|----|----|----------|-------|
| IF-Ideas | ideaId | -- | SubmitterIndex (submitterId, createdAt), StatusIndex (status, createdAt) | `priorityScore` is NOT a GSI sort key -- fetch by StatusIndex, sort client-side |
| IF-LeadershipContext | contextId | -- | -- | Supports versioning + CONFIG pointer. Active context via two `GetItem` calls |
| IF-IdeaComments | ideaId | commentId (ULID) | -- | Access routed through `get_comments` Lambda (enforces ownership) |
| IF-ScoringHistory | runId | -- | -- | TTL: 90 days. Audit trail of prioritization runs |

## Priority Score Formula

```
kpi_alignment_score = weighted_sum(kpi_scores, kpi_weights)  # normalized 0-100
priority_score = (
    kpi_alignment_score * weights.alignment +   # default 0.40
    impact_score        * weights.impact    +   # default 0.30
    (100 - effort_score) * weights.effort   +   # default 0.20
    urgency_score       * weights.urgency       # default 0.10
)
```

Weighted sum (not plain average) so high-weight KPIs dominate. Leadership configures all weights.

## CDK Stacks (3)

| Stack ID | Resources |
|----------|-----------|
| IF-Database | Cognito (3 groups), 4 DynamoDB tables, S3 + CloudFront, SNS alarms, $25/mo budget |
| IF-Functions | Lambda functions + layers, IAM roles, Bedrock access |
| IF-Workflows | Step Functions enrichment workflow, Cognito identity pool roles, EventBridge re-rank schedule |

Deploy order: IF-Database -> IF-Functions -> IF-Workflows.

## Lambda Functions

| Function | Purpose |
|----------|---------|
| `submit_idea` | Validate + rate-limit, create Ideas stub, start enrichment SFN |
| `get_comments` | Ownership-enforced IdeaComments fetch (users can only see comments on their own ideas) |
| `update_idea` | Admin: status, notes, timeline, priority override (clamped 0-100) |
| `update_context` | Save LeadershipContext version + update CONFIG pointer (transactional), invoke AgentCore re-rank |
| `notify` | SES notifications on DynamoDB Stream status changes (filtered in-handler, not at stream level) |

## Cognito Groups & Permissions

| Group | DynamoDB | Lambda |
|-------|----------|--------|
| `users` | PutItem on Ideas (own), Query SubmitterIndex | submit_idea, get_comments |
| `admins` | Full Ideas/Comments/ScoringHistory read/write | update_idea |
| `leadership` | Full LeadershipContext access, Ideas + ScoringHistory read | update_context |

Lambda functions use execution roles, not identity pool roles. `callerRole` derived from Lambda invocation context, not user-supplied body.

## Agents

| Agent | Runtime | Model | Trigger | Duration |
|-------|---------|-------|---------|----------|
| Enrichment | Lambda + Strands | Haiku 4.5 (testing/optimized), Sonnet 4.5 (premium) | On submission | ~5-10s |
| Prioritization | AgentCore + Strands | Haiku 4.5 (testing), Sonnet 4.5 (optimized), Opus 4.5 (premium) | Context change / weekly | ~30-60s |

Tools: `get_leadership_context`, `save_enriched_idea` (enrichment); `get_all_active_ideas`, `score_idea_alignment`, `update_idea_scores`, `submit_ranking_results` (prioritization).

## Frontend Views

| View | Who | Purpose |
|------|-----|---------|
| Submit Idea | All | Pain point textarea + submit |
| My Ideas | All | Personal dashboard -- own ideas, statuses, admin notes |
| Admin Table | Admins | Cloudscape Table, client-side priority sort, filters, expandable detail, bulk actions |
| Leadership Portal | Leadership | KPI/initiative input, weight sliders (live sum validation), "Save & Re-rank" |
| Scoring History | Admins + Leadership | Prioritization run audit trail |

### Screenshots

![Submit Idea](docs/images/landing_page.png)
*Submit a pain point in plain English*

![My Ideas](docs/images/my_ideas.png)
*Personal idea dashboard with statuses and admin notes*

![Admin Table](docs/images/admin_table.png)
*Admin backlog view with priority sorting and filters*

![Leadership Portal](docs/images/leadership_portal.png)
*KPI configuration and priority weight sliders*

![Scoring History](docs/images/scoring_history.png)
*Prioritization run audit trail*

## Testing

```bash
cd apps/agents && uv run pytest tests/ --cov=. -v     # Agent tests (moto + mocks)
cd apps/functions && uv run pytest tests/ --cov=. -v   # Function tests
cd apps/web && npm run test:coverage                    # Frontend unit tests (Vitest)
cd apps/web && npm run test:e2e                         # Playwright E2E
cd apps/infra && npm test                               # CDK assertions (Jest)
```

## Key Design Decisions

- **`priorityScore` not a GSI sort key** -- every re-ranking updates it on every idea, requiring delete+reinsert on GSI. Fetch by StatusIndex, sort client-side instead
- **Re-ranking skips Step Functions** -- single AgentCore invocation, no branching needed
- **KPI alignment uses weighted sum, not average** -- preserves signal of which KPIs matter most
- **Enrichment is idempotent** -- `attribute_not_exists(enrichedAt)` condition prevents double-enrichment on SFN retries
- **`urgencyScore` is agent-computed, not user-input** -- prevents bias from self-reporting
- **Raw pain point is sacred** -- `rawPainPoint` written once, never modified
- **`update_idea_scores` uses parallel UpdateItem** -- not BatchWriteItem (doesn't support attribute updates) or TransactWriteItem (all-or-nothing wrong here)
- **`notify` filters in-handler** -- DynamoDB Streams don't support field-level filter patterns
- **Rate limiting at submit** -- per-user DynamoDB counter with 1-hour TTL window

## Deployment

```bash
# Dev account
cd apps/infra && npm run deploy

# Prod (via PSP CodeCommit pipeline)
git push codecommit main

# Frontend
./deploy-frontend.sh
```

Deployment tiers: `testing` (~$1/mo), `optimized` (~$3/mo), `premium` (~$8/mo). Set via `deploymentTier` in `config.json`.

## Known TODOs

- ~~**Markdown tables in AdminTable**: Add `remark-gfm` plugin to `react-markdown` in `AdminTable.tsx` for proper GFM table rendering~~ DONE

## UI Formatting Note

This project does not have a chat interface (it is an idea submission/voting system). The admin table uses `react-markdown` + `remark-gfm` for rendering enriched idea content with full GFM support (tables, strikethrough, task lists). UI polish includes CSS custom properties (`:root` dark/light color palette with `if-` prefix), notification toasts (Flashbar with auto-dismiss), keyboard shortcuts (Ctrl+K focus filter, Esc close split panel), empty state illustrations, responsive media queries, light mode Authenticator/TopNavigation polish, and smooth theme transitions. Session persistence sidebar and metric card hover effects from [recon-ai](https://github.com/jfowler-cloud/recon-ai) are not applicable (no chat interface).

## PSP Integration

Monitored by Project Status Portal. Test commands in `config.json`. Prod deployment via CodeCommit pipeline managed by PSP.
