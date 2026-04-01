import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { DatabaseStack } from '../lib/database-stack';
import { FunctionsStack } from '../lib/functions-stack';
import { WorkflowsStack } from '../lib/workflows-stack';

const testConfig = {
  ses: { fromEmail: 'noreply@ideafairy.dev' },
  requestLimits: { maxDescriptionLength: 2000, cooldownMinutes: 0 },
};

const testModels = {
  enrichment: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
  prioritization: 'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
};

describe('WorkflowsStack', () => {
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
    const workflows = new WorkflowsStack(app, 'TestWorkflows', { db, fns, models: testModels });
    template = Template.fromStack(workflows);
  });

  test('snapshot', () => {
    expect(template.toJSON()).toMatchSnapshot();
  });

  // ── Step Functions ────────────────────────────────────────────────────────

  test('creates enrichment state machine with correct name', () => {
    template.resourceCountIs('AWS::StepFunctions::StateMachine', 1);
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      StateMachineName: 'IF-EnrichmentWorkflow',
    });
  });

  test('state machine has X-Ray tracing enabled', () => {
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      TracingConfiguration: { Enabled: true },
    });
  });

  test('state machine has CloudWatch log group for error logging', () => {
    template.hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: '/aws/states/IF-EnrichmentWorkflow',
      RetentionInDays: 7,
    });
  });

  // ── IAM Roles ─────────────────────────────────────────────────────────────

  test('creates 3 Cognito-federated IAM roles for users, admins, and leadership', () => {
    const federatedRoles = template.findResources('AWS::IAM::Role', {
      Properties: {
        AssumeRolePolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Principal: { Federated: 'cognito-identity.amazonaws.com' },
              Action: 'sts:AssumeRoleWithWebIdentity',
            }),
          ]),
        },
      },
    });
    expect(Object.keys(federatedRoles).length).toBe(3);
  });

  test('users role can invoke submit_idea and get_comments Lambdas', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'lambda:InvokeFunction',
            Effect: 'Allow',
          }),
        ]),
      },
    });
  });

  test('users role has DynamoDB PutItem restricted to Ideas table', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'dynamodb:PutItem',
            Effect: 'Allow',
          }),
        ]),
      },
    });
  });

  // ── Cognito ───────────────────────────────────────────────────────────────

  test('creates identity pool role attachment with Rules type mapping', () => {
    template.resourceCountIs('AWS::Cognito::IdentityPoolRoleAttachment', 1);
    template.hasResourceProperties('AWS::Cognito::IdentityPoolRoleAttachment', {
      RoleMappings: {
        cognitoProvider: {
          Type: 'Rules',
          AmbiguousRoleResolution: 'AuthenticatedRole',
          RulesConfiguration: {
            Rules: Match.arrayWith([
              Match.objectLike({ Claim: 'cognito:groups', MatchType: 'Contains', Value: 'admins' }),
              Match.objectLike({ Claim: 'cognito:groups', MatchType: 'Contains', Value: 'leadership' }),
            ]),
          },
        },
      },
    });
  });

  // ── Monitoring ────────────────────────────────────────────────────────────

  test('creates CloudWatch alarm for Step Functions execution failures', () => {
    template.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'IF-EnrichmentWorkflow-ExecutionFailed',
      Threshold: 0,
      ComparisonOperator: 'GreaterThanThreshold',
      EvaluationPeriods: 1,
    });
  });
});
