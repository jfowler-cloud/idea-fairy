# Runbook: Idea Fairy

## Quick Reference

- **PSP Dashboard**: Project Status Portal -> select `idea-fairy`
- **Logs**: CloudWatch Log Groups: `/aws/lambda/IdeaFairy-*`
- **Alarms**: CloudWatch Alarms filtered by tag `Project=idea-fairy`
- **Repo**: `github.com/jfowler-cloud/idea-fairy`
- **Config**: `config.json` (deployment tier, model selection)

---

## Common Scenarios

### Tests failing in PSP

1. Open PSP dashboard, click the `idea-fairy` project
2. Review findings in the Findings tab
3. Check if it's a flaky test (re-trigger single project run from PSP)
4. If persistent: check CloudWatch logs for the CodeBuild run
5. If auto-fixable: PSP's fix agent may already have a draft PR

### Lambda errors spiking

1. Open CloudWatch -> Log Insights for the failing function
2. Query:
   ```
   fields @timestamp, @message
   | filter @message like /ERROR/
   | sort @timestamp desc
   | limit 20
   ```
3. Check if it's a transient AWS issue (DynamoDB throttle, Bedrock throttle)
4. Check if a recent deploy introduced a regression — compare with last git tag

### Idea enrichment not running

1. Check CloudWatch logs for `IdeaFairy-submit-idea` Lambda — did the Step Functions execution start?
2. Open Step Functions console, find the execution for the failed idea
3. Check if the `EnrichIdea` state failed — look at the error and cause
4. Common causes:
   - Bedrock model access not enabled for the region
   - Lambda memory/timeout insufficient (check `functions-stack.ts`)
   - `enrichedAt` condition conflict (enrichment already ran — not an error)

### Re-ranking not triggering after saving leadership context

1. Check CloudWatch logs for `IdeaFairy-update-context` Lambda
2. Verify the `TransactWriteItems` call succeeded (version increment + CONFIG pointer)
3. Check if the AgentCore runtime is deployed (`functions-stack.ts`)
4. Check AgentCore logs in CloudWatch for the prioritization session

### Coverage dropped

1. PSP will show a `COVERAGE_DROP` finding
2. Check the PR that caused it — were tests removed or was code added without tests?
3. Frontend threshold: 80% lines/branches/functions/statements (vitest.config.ts — see TODO for original targets)
4. Backend threshold: verify `pytest-cov` is in dev dependencies

### Project shows SETUP_FAILURE in PSP

1. Usually a git clone or dependency install issue in CodeBuild
2. Check CodeBuild logs for the failed build
3. Common causes:
   - Expired or invalid GitHub PAT
   - Deleted branch
   - `package-lock.json` conflicts
4. PSP auto-disables after 3 consecutive setup failures — re-enable from PSP admin

### Status change emails not sending

1. SES starts in sandbox mode — verify both sender (`noreply@ideafairy.dev`) and recipient emails in SES console
2. Check CloudWatch logs for `IdeaFairy-notify` Lambda
3. If `SES.SendEmailError` is in logs, check SES sending limits and verify domain
4. For production: request SES production access to remove sandbox restrictions

### "User is not authorized" on DynamoDB/Lambda calls

1. Verify the user is assigned to a Cognito group: `users`, `admins`, or `leadership`
2. Check the identity pool role mapping in Cognito console
3. Verify IAM policies in `workflows-stack.ts` (identity pool role bindings) are correct for the affected group

### Frontend shows "Network error" on submit

1. Check that `setup-env.sh` ran after the latest CDK deploy
2. Open `apps/web/.env` — verify all `VITE_*` variables are populated
3. Check browser DevTools network tab for the failing request
4. Check Cognito identity pool credentials are valid (Amplify session not expired)

---

## Deployment

### Normal deploy

```bash
cd apps/infra
npm run deploy                    # deploys all stacks in order: database → functions → workflows
cd ../..
./scripts/setup-env.sh           # refresh apps/web/.env from CDK outputs
```

### Rollback a broken deploy

```bash
# 1. Find last known-good tag
git log --oneline -10

# 2. Checkout that tag
git checkout v1.1.0

# 3. Redeploy
cd apps/infra && npx cdk deploy --all --require-approval never

# 4. Fix forward on a branch
git checkout main
git checkout -b fix/rollback-issue
```

### Check stack status

```bash
aws cloudformation describe-stacks --stack-name IdeaFairy-Functions --query 'Stacks[0].StackStatus'
```

---

## DynamoDB Recovery

All tables have Point-in-Time Recovery (PITR) enabled.

```bash
# Restore to a specific timestamp (creates a NEW table)
aws dynamodb restore-table-to-point-in-time \
  --source-table-name IdeaFairy-Ideas \
  --target-table-name IdeaFairy-Ideas-Restored \
  --restore-date-time "2026-03-06T08:00:00Z"

# Verify restored data
aws dynamodb scan --table-name IdeaFairy-Ideas-Restored --max-items 5
```

**RTO**: ~30 minutes (manual process)
**RPO**: Up to the second (PITR granularity)

---

## Useful Commands

```bash
# Run all tests locally
cd apps/agents && uv run pytest tests/ -v
cd apps/functions && uv run pytest tests/ -v
cd apps/web && npm run test:coverage
cd apps/web && npm run test:e2e

# Check CDK diff before deploying
cd apps/infra && npx cdk diff

# View Lambda logs (last 30 minutes)
aws logs tail /aws/lambda/IdeaFairy-submit-idea --since 30m --follow

# Manually trigger a re-ranking run (invoke update_context with a dummy payload)
aws lambda invoke \
  --function-name IdeaFairy-update-context \
  --payload '{"trigger":"manual"}' \
  /tmp/response.json
cat /tmp/response.json

# Check ScoringHistory for recent runs
aws dynamodb scan --table-name IdeaFairy-ScoringHistory \
  --limit 5 \
  --query 'Items[*].{runId:runId.S,triggeredBy:triggeredBy.S,ideasScored:ideasScored.N,createdAt:createdAt.N}'
```

---

## Cost Monitoring

Expected monthly cost: ~$2-6 (TESTING tier). See README for per-service breakdown.

If cost exceeds threshold:
1. Check `deploymentTier` in `config.json` — switch from PREMIUM to OPTIMIZED or TESTING
2. Check AgentCore session count in CloudWatch (prioritization agent)
3. Check Bedrock token usage metrics
4. Verify ScoringHistory TTL is set (90 days) — old records should be expiring
