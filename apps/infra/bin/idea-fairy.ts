#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import * as fs from 'fs';
import * as path from 'path';
import { DatabaseStack } from '../lib/database-stack';
import { FunctionsStack } from '../lib/functions-stack';
import { WorkflowsStack } from '../lib/workflows-stack';

const app = new cdk.App();

const config = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', '..', 'config.json'), 'utf-8')
);
const tier = (app.node.tryGetContext('deploymentTier') || config.deploymentTier) as string;
const models = config.models[tier] || config.models['testing'];

const env = {
  account: process.env.CDK_DEFAULT_ACCOUNT || process.env.AWS_ACCOUNT_ID,
  region: process.env.CDK_DEFAULT_REGION || process.env.AWS_REGION || config.awsRegion,
};

const tags = {
  Project: 'IdeaFairy',
  Environment: app.node.tryGetContext('environment') || 'dev',
  ManagedBy: 'CDK',
  CostCenter: 'portfolio',
};

// Stack 1: stateful resources — deploy first, all downstream stacks depend on it
const db = new DatabaseStack(app, 'IF-Database', {
  env, tags,
  description: 'Idea Fairy — DynamoDB tables, Cognito, Secrets Manager, S3/CloudFront',
});

// Stack 2: Lambda functions + IAM roles
const fns = new FunctionsStack(app, 'IF-Functions', {
  env, tags, db, tier, models, config,
  description: 'Idea Fairy — Lambda functions, IAM roles',
});
fns.addDependency(db);

// Stack 3: Step Functions workflows + Cognito identity pool role bindings
const workflows = new WorkflowsStack(app, 'IF-Workflows', {
  env, tags, db, fns, models,
  description: 'Idea Fairy — Step Functions enrichment workflow, Cognito auth roles',
});
workflows.addDependency(fns);

app.synth();
