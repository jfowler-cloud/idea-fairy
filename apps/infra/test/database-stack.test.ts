import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { DatabaseStack } from '../lib/database-stack';

describe('DatabaseStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App({ context: { 'aws:cdk:bundling-stacks': [] } });
    const stack = new DatabaseStack(app, 'TestDatabase');
    template = Template.fromStack(stack);
  });

  test('snapshot', () => {
    expect(template.toJSON()).toMatchSnapshot();
  });

  // ── DynamoDB ──────────────────────────────────────────────────────────────

  test('creates 4 DynamoDB tables', () => {
    template.resourceCountIs('AWS::DynamoDB::Table', 4);
  });

  test('all tables use PAY_PER_REQUEST billing', () => {
    const tables = template.findResources('AWS::DynamoDB::Table');
    Object.values(tables).forEach((table: any) => {
      expect(table.Properties.BillingMode).toBe('PAY_PER_REQUEST');
    });
  });

  test('all tables use AWS_MANAGED encryption', () => {
    const tables = template.findResources('AWS::DynamoDB::Table');
    Object.values(tables).forEach((table: any) => {
      expect(table.Properties.SSESpecification?.SSEEnabled).toBe(true);
    });
  });

  test('Ideas table has PITR, NEW_AND_OLD_IMAGES stream, and 2 GSIs', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      StreamSpecification: { StreamViewType: 'NEW_AND_OLD_IMAGES' },
      GlobalSecondaryIndexes: Match.arrayWith([
        Match.objectLike({ IndexName: 'SubmitterIndex' }),
        Match.objectLike({ IndexName: 'StatusIndex' }),
      ]),
    });
  });

  test('ScoringHistory table has TTL attribute configured', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TimeToLiveSpecification: { AttributeName: 'expiresAt', Enabled: true },
    });
  });

  // ── Cognito ───────────────────────────────────────────────────────────────

  test('creates Cognito UserPool with email sign-in and password policy', () => {
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      UsernameAttributes: ['email'],
      AutoVerifiedAttributes: ['email'],
      Policies: {
        PasswordPolicy: {
          MinimumLength: 8,
          RequireLowercase: true,
          RequireUppercase: true,
          RequireNumbers: true,
        },
      },
    });
  });

  test('creates 3 Cognito user pool groups (users, admins, leadership)', () => {
    template.resourceCountIs('AWS::Cognito::UserPoolGroup', 3);
    template.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'users' });
    template.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'admins' });
    template.hasResourceProperties('AWS::Cognito::UserPoolGroup', { GroupName: 'leadership' });
  });

  test('creates identity pool with unauthenticated access disabled', () => {
    template.hasResourceProperties('AWS::Cognito::IdentityPool', {
      AllowUnauthenticatedIdentities: false,
    });
  });

  // ── Hosting ───────────────────────────────────────────────────────────────

  test('S3 hosting bucket blocks all public access', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  test('creates CloudFront distribution', () => {
    template.resourceCountIs('AWS::CloudFront::Distribution', 1);
    template.hasResourceProperties('AWS::CloudFront::Distribution', {
      DistributionConfig: Match.objectLike({
        DefaultRootObject: 'index.html',
        HttpVersion: 'http2',
      }),
    });
  });

  // ── Monitoring ────────────────────────────────────────────────────────────

  test('creates SNS alarm topic named IF-Alarms', () => {
    template.hasResourceProperties('AWS::SNS::Topic', {
      TopicName: 'IF-Alarms',
    });
  });

  test('creates 4 CloudWatch throttle alarms (one per table)', () => {
    const alarms = template.findResources('AWS::CloudWatch::Alarm', {
      Properties: {
        ComparisonOperator: 'GreaterThanThreshold',
        Threshold: 0,
        EvaluationPeriods: 1,
      },
    });
    expect(Object.keys(alarms).length).toBe(4);
  });

  test('creates monthly budget alarm at $25', () => {
    template.hasResourceProperties('AWS::Budgets::Budget', {
      Budget: {
        BudgetName: 'idea-fairy-monthly',
        BudgetLimit: { Amount: 25, Unit: 'USD' },
        BudgetType: 'COST',
        TimeUnit: 'MONTHLY',
      },
    });
  });
});
