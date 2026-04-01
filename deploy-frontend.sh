#!/bin/bash
# deploy-frontend.sh — build frontend and deploy to CloudFront
# Usage: ./deploy-frontend.sh
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Getting deployment info from CloudFormation..."
HOSTING_BUCKET=$(aws cloudformation list-stack-resources --stack-name IF-Database \
  --query "StackResourceSummaries[?LogicalResourceId=='HostingBucket5DAC2127'].PhysicalResourceId" --output text)
DISTRIBUTION_DOMAIN=$(aws cloudformation describe-stacks --stack-name IF-Database \
  --query "Stacks[0].Outputs[?OutputKey=='DistributionDomain'].OutputValue" --output text)
DISTRIBUTION_ID=$(aws cloudfront list-distributions \
  --query "DistributionList.Items[?DomainName=='${DISTRIBUTION_DOMAIN}'].Id" --output text)

if [ -z "$HOSTING_BUCKET" ] || [ "$HOSTING_BUCKET" = "None" ]; then
  echo "IF-Database stack not found. Deploy infra first: cd apps/infra && npx cdk deploy --all"
  exit 1
fi

echo "Populating frontend env vars from CloudFormation outputs..."
extract_output() {
  local stack="$1" key="$2"
  aws cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].Outputs[?OutputKey=='${key}'].OutputValue" --output text
}

export VITE_AWS_REGION="${AWS_REGION:-us-east-1}"
export VITE_USER_POOL_ID=$(extract_output "IF-Database" "UserPoolId")
export VITE_USER_POOL_CLIENT_ID=$(extract_output "IF-Database" "UserPoolClientId")
export VITE_IDENTITY_POOL_ID=$(extract_output "IF-Database" "IdentityPoolId")
export VITE_IDEAS_TABLE=$(extract_output "IF-Database" "IdeasTableName")
export VITE_LEADERSHIP_CONTEXT_TABLE=$(extract_output "IF-Database" "LeadershipContextTableName")
export VITE_IDEA_COMMENTS_TABLE=$(extract_output "IF-Database" "IdeaCommentsTableName")
export VITE_SCORING_HISTORY_TABLE=$(extract_output "IF-Database" "ScoringHistoryTableName")
export VITE_SUBMIT_IDEA_FN=$(extract_output "IF-Functions" "SubmitIdeaFnName")
export VITE_GET_COMMENTS_FN=$(extract_output "IF-Functions" "GetCommentsFnName")
export VITE_UPDATE_IDEA_FN=$(extract_output "IF-Functions" "UpdateIdeaFnName")
export VITE_UPDATE_CONTEXT_FN=$(extract_output "IF-Functions" "UpdateContextFnName")

echo "  User Pool: $VITE_USER_POOL_ID"
echo "  Identity Pool: $VITE_IDENTITY_POOL_ID"

echo "Building frontend..."
cd "$SCRIPT_DIR/apps/web"
npm ci --quiet
npm run build

echo "Uploading to S3: $HOSTING_BUCKET"
aws s3 sync dist s3://$HOSTING_BUCKET --delete

echo "Invalidating CloudFront cache..."
aws cloudfront create-invalidation --distribution-id $DISTRIBUTION_ID --paths "/*" > /dev/null

echo "Deployment complete!"
echo "https://$DISTRIBUTION_DOMAIN"
