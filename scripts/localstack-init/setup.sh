#!/bin/bash
# LocalStack initialization — mirrors CDK stack definitions for local development.
# Runs automatically when LocalStack starts (mounted in /etc/localstack/init/ready.d).

set -e

REGION="us-east-1"
ENDPOINT="http://localhost:4566"
AWS="aws --endpoint-url=$ENDPOINT --region=$REGION"

echo "[localstack-init] Creating DynamoDB tables..."

# Ideas table
$AWS dynamodb create-table \
  --table-name IdeaFairy-Ideas-local \
  --attribute-definitions \
    AttributeName=ideaId,AttributeType=S \
    AttributeName=submitterId,AttributeType=S \
    AttributeName=status,AttributeType=S \
    AttributeName=createdAt,AttributeType=N \
  --key-schema \
    AttributeName=ideaId,KeyType=HASH \
  --global-secondary-indexes \
    '[
      {
        "IndexName": "SubmitterIndex",
        "KeySchema": [{"AttributeName":"submitterId","KeyType":"HASH"},{"AttributeName":"createdAt","KeyType":"RANGE"}],
        "Projection": {"ProjectionType":"ALL"}
      },
      {
        "IndexName": "StatusIndex",
        "KeySchema": [{"AttributeName":"status","KeyType":"HASH"},{"AttributeName":"createdAt","KeyType":"RANGE"}],
        "Projection": {"ProjectionType":"ALL"}
      }
    ]' \
  --billing-mode PAY_PER_REQUEST \
  2>/dev/null || echo "  IdeaFairy-Ideas-local already exists"

# LeadershipContext table
$AWS dynamodb create-table \
  --table-name IdeaFairy-LeadershipContext-local \
  --attribute-definitions AttributeName=contextId,AttributeType=S \
  --key-schema AttributeName=contextId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST \
  2>/dev/null || echo "  IdeaFairy-LeadershipContext-local already exists"

# IdeaComments table
$AWS dynamodb create-table \
  --table-name IdeaFairy-IdeaComments-local \
  --attribute-definitions \
    AttributeName=ideaId,AttributeType=S \
    AttributeName=commentId,AttributeType=S \
  --key-schema \
    AttributeName=ideaId,KeyType=HASH \
    AttributeName=commentId,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  2>/dev/null || echo "  IdeaFairy-IdeaComments-local already exists"

# ScoringHistory table
$AWS dynamodb create-table \
  --table-name IdeaFairy-ScoringHistory-local \
  --attribute-definitions AttributeName=runId,AttributeType=S \
  --key-schema AttributeName=runId,KeyType=HASH \
  --billing-mode PAY_PER_REQUEST \
  2>/dev/null || echo "  IdeaFairy-ScoringHistory-local already exists"

echo "[localstack-init] Seeding SSM parameters..."

$AWS ssm put-parameter \
  --name "/idea-fairy/local/ideas-table" \
  --value "IdeaFairy-Ideas-local" \
  --type String \
  --overwrite 2>/dev/null || true

$AWS ssm put-parameter \
  --name "/idea-fairy/local/context-table" \
  --value "IdeaFairy-LeadershipContext-local" \
  --type String \
  --overwrite 2>/dev/null || true

$AWS ssm put-parameter \
  --name "/idea-fairy/local/comments-table" \
  --value "IdeaFairy-IdeaComments-local" \
  --type String \
  --overwrite 2>/dev/null || true

$AWS ssm put-parameter \
  --name "/idea-fairy/local/scoring-history-table" \
  --value "IdeaFairy-ScoringHistory-local" \
  --type String \
  --overwrite 2>/dev/null || true

echo "[localstack-init] Done. LocalStack is ready for local development."
