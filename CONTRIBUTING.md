# Contributing to Idea Fairy

Thanks for your interest in contributing! This guide will help you get set up and submit changes.

## Prerequisites

- **Node.js** 22+ and npm
- **Python** 3.12+
- **uv** — Python package manager ([install](https://docs.astral.sh/uv/getting-started/installation/))
- **AWS CLI** configured with credentials
- **AWS CDK** bootstrapped in your target account/region

## Local Setup

```bash
git clone https://github.com/jfowler-cloud/idea-fairy.git
cd idea-fairy

# Deploy infrastructure
cd apps/infra
npm install
npm run deploy

# Populate frontend .env from CDK outputs
cd ../..
./scripts/setup-env.sh

# Start frontend locally
./dev.sh
```

## Running Tests

### Backend (Python)

```bash
# Agent tests
cd apps/agents
uv sync --all-extras
uv run pytest tests/ -v
uv run pytest tests/ --cov=. --cov-report=term-missing

# Function tests
cd apps/functions
uv sync --all-extras
uv run pytest tests/ -v
```

All AWS SDK calls are mocked via `moto` and `unittest.mock` — no live AWS resources needed.

### Frontend (TypeScript)

```bash
cd apps/web
npm install
npm test                  # Vitest unit tests
npm run test:coverage     # with coverage report
npm run test:e2e          # Playwright end-to-end (headless)
npm run test:e2e:headed   # Playwright with browser visible
```

## Submitting Changes

1. Fork the repository
2. Create a feature branch from `main`: `git checkout -b feat/your-feature`
3. Make your changes
4. Run all tests and ensure they pass
5. Commit with a descriptive message following the project's commit style:
   - `feat:` for new features
   - `fix:` for bug fixes
   - `docs:` for documentation changes
   - `chore:` for maintenance tasks
6. Push to your fork and open a pull request against `main`

## Code Style

- **Python**: Follow existing patterns — Pydantic for config, Lambda Powertools for logging/tracing, `moto` for test mocking
- **TypeScript/React**: Cloudscape components, Vitest for unit tests, Playwright for E2E
- **Infrastructure**: AWS CDK in TypeScript

## Reporting Issues

Open an issue on GitHub with:
- A clear description of the problem or feature request
- Steps to reproduce (for bugs)
- Expected vs actual behavior
