/**
 * WorkflowsStack — Step Functions enrichment workflow + Cognito identity pool role bindings.
 *
 * Depends on FunctionsStack. Binds scoped IAM roles to Cognito groups.
 */
import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { DatabaseStack } from './database-stack';
import { FunctionsStack } from './functions-stack';

interface WorkflowsStackProps extends cdk.StackProps {
  db: DatabaseStack;
  fns: FunctionsStack;
  models: { enrichment: string; prioritization: string };
}

export class WorkflowsStack extends cdk.Stack {
  readonly enrichmentWorkflow: sfn.StateMachine;

  constructor(scope: Construct, id: string, props: WorkflowsStackProps) {
    super(scope, id, props);

    const { db, fns, models } = props;

    // Bedrock permissions — cover foundation-model and inference-profile ARNs for Claude 4.x
    const bedrockModelArns = [
      `arn:aws:bedrock:*::foundation-model/anthropic.claude-*-4-*`,
      `arn:aws:bedrock:*:${this.account}:inference-profile/us.anthropic.claude-*-4-*`,
    ];

    // ── Enrichment Workflow ───────────────────────────────────────────────────
    // submit_idea Lambda starts this; it invokes the enrichment agent then
    // updates the idea status to 'submitted' (enrichment complete).

    const enrichStep = new tasks.LambdaInvoke(this, 'EnrichIdea', {
      lambdaFunction: fns.enrichmentAgentFn,
      outputPath: '$.Payload',
      retryOnServiceExceptions: true,
    });
    enrichStep.addRetry({ maxAttempts: 2, interval: cdk.Duration.seconds(5), backoffRate: 2 });

    const logGroup = new logs.LogGroup(this, 'EnrichmentWorkflowLogs', {
      logGroupName: '/aws/states/IF-EnrichmentWorkflow',
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    this.enrichmentWorkflow = new sfn.StateMachine(this, 'EnrichmentWorkflow', {
      stateMachineName: 'IF-EnrichmentWorkflow',
      definition: enrichStep,
      timeout: cdk.Duration.minutes(5),
      logs: { destination: logGroup, level: sfn.LogLevel.ERROR },
      tracingEnabled: true,
    });

    // ── Cognito Identity Pool Role Bindings ───────────────────────────────────
    // Three scoped IAM roles — one per Cognito group.

    // users: PutItem on Ideas (own items via submitterId condition) + invoke submit_idea + get_comments
    const usersRole = new iam.Role(this, 'UsersRole', {
      assumedBy: new iam.FederatedPrincipal(
        'cognito-identity.amazonaws.com',
        {
          StringEquals: { 'cognito-identity.amazonaws.com:aud': db.identityPool.ref },
          'ForAnyValue:StringLike': { 'cognito-identity.amazonaws.com:amr': 'authenticated' },
        },
        'sts:AssumeRoleWithWebIdentity',
      ),
    });
    usersRole.addToPolicy(new iam.PolicyStatement({
      actions: ['dynamodb:PutItem'],
      resources: [db.ideasTable.tableArn],
      conditions: {
        'ForAllValues:StringEquals': { 'dynamodb:LeadingKeys': ['${cognito-identity.amazonaws.com:sub}'] },
      },
    }));
    usersRole.addToPolicy(new iam.PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: [`${db.ideasTable.tableArn}/index/SubmitterIndex`],
    }));
    usersRole.addToPolicy(new iam.PolicyStatement({
      actions: ['lambda:InvokeFunction'],
      resources: [fns.submitIdeaFn.functionArn, fns.getCommentsFn.functionArn],
    }));
    usersRole.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModelWithResponseStream', 'bedrock:InvokeModel'],
      resources: bedrockModelArns,
    }));

    // admins: full Ideas read/write + comments + scoring history + invoke update_idea
    const adminsRole = new iam.Role(this, 'AdminsRole', {
      assumedBy: new iam.FederatedPrincipal(
        'cognito-identity.amazonaws.com',
        {
          StringEquals: { 'cognito-identity.amazonaws.com:aud': db.identityPool.ref },
          'ForAnyValue:StringLike': { 'cognito-identity.amazonaws.com:amr': 'authenticated' },
        },
        'sts:AssumeRoleWithWebIdentity',
      ),
    });
    [db.ideasTable, db.ideaCommentsTable, db.scoringHistoryTable].forEach(t =>
      t.grantReadWriteData(adminsRole)
    );
    db.leadershipContextTable.grantReadWriteData(adminsRole);
    adminsRole.addToPolicy(new iam.PolicyStatement({
      actions: ['lambda:InvokeFunction'],
      resources: [fns.submitIdeaFn.functionArn, fns.updateIdeaFn.functionArn, fns.getCommentsFn.functionArn, fns.updateContextFn.functionArn],
    }));
    adminsRole.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModelWithResponseStream', 'bedrock:InvokeModel'],
      resources: bedrockModelArns,
    }));

    // leadership: full LeadershipContext + Ideas/ScoringHistory read + invoke update_context
    const leadershipRole = new iam.Role(this, 'LeadershipRole', {
      assumedBy: new iam.FederatedPrincipal(
        'cognito-identity.amazonaws.com',
        {
          StringEquals: { 'cognito-identity.amazonaws.com:aud': db.identityPool.ref },
          'ForAnyValue:StringLike': { 'cognito-identity.amazonaws.com:amr': 'authenticated' },
        },
        'sts:AssumeRoleWithWebIdentity',
      ),
    });
    db.leadershipContextTable.grantReadWriteData(leadershipRole);
    [db.ideasTable, db.scoringHistoryTable].forEach(t => t.grantReadData(leadershipRole));
    leadershipRole.addToPolicy(new iam.PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: [`${db.ideasTable.tableArn}/index/SubmitterIndex`],
    }));
    leadershipRole.addToPolicy(new iam.PolicyStatement({
      actions: ['lambda:InvokeFunction'],
      resources: [fns.updateContextFn.functionArn, fns.submitIdeaFn.functionArn, fns.getCommentsFn.functionArn, fns.updateIdeaFn.functionArn],
    }));
    leadershipRole.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModelWithResponseStream', 'bedrock:InvokeModel'],
      resources: bedrockModelArns,
    }));

    // Attach roles to identity pool via role mappings
    new cognito.CfnIdentityPoolRoleAttachment(this, 'IdentityPoolRoles', {
      identityPoolId: db.identityPool.ref,
      roles: { authenticated: usersRole.roleArn },
      roleMappings: {
        cognitoProvider: {
          identityProvider: `cognito-idp.${this.region}.amazonaws.com/${db.userPool.userPoolId}:${db.userPoolClient.userPoolClientId}`,
          type: 'Rules',
          ambiguousRoleResolution: 'AuthenticatedRole',
          rulesConfiguration: {
            rules: [
              {
                claim: 'cognito:groups',
                matchType: 'Contains',
                value: 'admins',
                roleArn: adminsRole.roleArn,
              },
              {
                claim: 'cognito:groups',
                matchType: 'Contains',
                value: 'leadership',
                roleArn: leadershipRole.roleArn,
              },
            ],
          },
        },
      },
    });

    // ── CloudWatch Alarms ─────────────────────────────────────────────────────

    const sfnFailedAlarm = new cloudwatch.Alarm(this, 'EnrichmentWorkflowFailedAlarm', {
      alarmName: 'IF-EnrichmentWorkflow-ExecutionFailed',
      metric: this.enrichmentWorkflow.metricFailed({ period: cdk.Duration.minutes(5) }),
      threshold: 0,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      alarmDescription: 'Enrichment workflow execution failed',
    });
    sfnFailedAlarm.addAlarmAction(new cwActions.SnsAction(db.alarmTopic));

    // ── Stack Outputs ─────────────────────────────────────────────────────────

    new cdk.CfnOutput(this, 'EnrichmentWorkflowArn', {
      value: this.enrichmentWorkflow.stateMachineArn,
      exportName: 'IF-EnrichmentWorkflowArn',
    });
  }
}
