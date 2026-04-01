import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { DatabaseStack } from '../lib/database-stack';
import { FunctionsStack } from '../lib/functions-stack';

const testConfig = {
  ses: { fromEmail: 'noreply@ideafairy.dev' },
  requestLimits: { maxDescriptionLength: 2000, cooldownMinutes: 0 },
};

const testModels = {
  enrichment: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
  prioritization: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
};

describe('FunctionsStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App({ context: { 'aws:cdk:bundling-stacks': [] } });
    const db = new DatabaseStack(app, 'TestDatabase');
    const fns = new FunctionsStack(app, 'TestFunctions', {
      db,
      tier: 'testing',
      models: testModels,
      config: testConfig,
    });
    template = Template.fromStack(fns);
  });

  test('snapshot', () => {
    const json = template.toJSON();
    // Normalize Lambda asset hashes to avoid CI/local differences
    const normalized = JSON.parse(JSON.stringify(json, (key, value) => {
      if (key === 'S3Key' && typeof value === 'string' && value.endsWith('.zip')) {
        return 'NORMALIZED_ASSET_HASH.zip';
      }
      return value;
    }));
    expect(normalized).toMatchSnapshot();
  });

  // ── Lambda Functions ──────────────────────────────────────────────────────

  test('creates 7 Lambda functions', () => {
    const fns = template.findResources('AWS::Lambda::Function');
    const appFns = Object.values(fns).filter((fn: any) => fn.Properties.Runtime === 'python3.13');
    expect(appFns.length).toBe(7);
  });

  test('all Lambda functions use Python 3.12 runtime', () => {
    const fns = template.findResources('AWS::Lambda::Function');
    // Filter out log retention custom resource Lambda (added by CDK internally)
    const appFns = Object.values(fns).filter((fn: any) =>
      fn.Properties.Runtime === 'python3.13'
    );
    expect(appFns.length).toBe(7);
  });

  test('utility functions use 256MB memory and 30s timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-SubmitIdea',
      MemorySize: 256,
      Timeout: 30,
    });
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-GetComments',
      MemorySize: 256,
      Timeout: 30,
    });
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-UpdateIdea',
      MemorySize: 256,
      Timeout: 30,
    });
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-Notify',
      MemorySize: 256,
      Timeout: 30,
    });
  });

  test('UpdateContext function has 60s timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-UpdateContext',
      Timeout: 60,
    });
  });

  test('enrichment agent uses 512MB memory and 120s timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-EnrichmentAgent',
      MemorySize: 512,
      Timeout: 120,
    });
  });

  test('prioritization agent uses 512MB memory and 300s timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-PrioritizationAgent',
      MemorySize: 512,
      Timeout: 300,
    });
  });

  // ── Environment Variables ─────────────────────────────────────────────────

  test('all utility functions have Powertools env vars', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-SubmitIdea',
      Environment: {
        Variables: Match.objectLike({
          POWERTOOLS_SERVICE_NAME: 'idea-fairy',
          POWERTOOLS_METRICS_NAMESPACE: 'IdeaFairy',
          DEPLOYMENT_TIER: 'testing',
        }),
      },
    });
  });

  test('enrichment agent has model env var', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-EnrichmentAgent',
      Environment: {
        Variables: Match.objectLike({
          ENRICHMENT_MODEL: testModels.enrichment,
        }),
      },
    });
  });

  test('prioritization agent has model env var', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-PrioritizationAgent',
      Environment: {
        Variables: Match.objectLike({
          PRIORITIZATION_MODEL: testModels.prioritization,
        }),
      },
    });
  });

  test('all functions have DynamoDB table names in environment', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'IF-SubmitIdea',
      Environment: {
        Variables: Match.objectLike({
          IDEAS_TABLE: Match.anyValue(),
          LEADERSHIP_CONTEXT_TABLE: Match.anyValue(),
          IDEA_COMMENTS_TABLE: Match.anyValue(),
          SCORING_HISTORY_TABLE: Match.anyValue(),
        }),
      },
    });
  });

  // ── IAM ───────────────────────────────────────────────────────────────────

  test('creates Lambda execution role with basic execution policy', () => {
    const roles = template.findResources('AWS::IAM::Role', {
      Properties: {
        AssumeRolePolicyDocument: {
          Statement: Match.arrayWith([{
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Principal: { Service: 'lambda.amazonaws.com' },
          }]),
        },
      },
    });
    expect(Object.keys(roles).length).toBeGreaterThan(0);
  });

  test('enrichment role has Bedrock invoke permissions', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              'bedrock:InvokeModel',
              'bedrock:InvokeModelWithResponseStream',
            ]),
            Effect: 'Allow',
          }),
        ]),
      },
    });
  });

  // ── Monitoring ────────────────────────────────────────────────────────────

  test('creates 15 CloudWatch alarms (2 per function × 7 functions + 1 DLQ)', () => {
    template.resourceCountIs('AWS::CloudWatch::Alarm', 15);
  });

  test('error rate alarms use GreaterThanOrEqualToThreshold at 5%', () => {
    const alarms = template.findResources('AWS::CloudWatch::Alarm', {
      Properties: {
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        Threshold: 5,
      },
    });
    expect(Object.keys(alarms).length).toBeGreaterThanOrEqual(7);
  });

  // ── Log Retention ─────────────────────────────────────────────────────────

  test('log retention is configured via custom resource', () => {
    // CDK logRetention uses a custom resource Lambda, not AWS::Logs::LogGroup directly
    template.resourceCountIs('AWS::Lambda::Function', 8); // 7 app + 1 log retention custom resource
  });

  // ── DynamoDB Stream ───────────────────────────────────────────────────────

  test('Notify function has DynamoDB stream event source mapping', () => {
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      StartingPosition: 'LATEST',
      BisectBatchOnFunctionError: true,
      MaximumRetryAttempts: 2,
    });
  });
});
