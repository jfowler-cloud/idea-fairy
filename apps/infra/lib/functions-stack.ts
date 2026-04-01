/**
 * FunctionsStack — Lambda functions, IAM roles.
 *
 * Depends on DatabaseStack for table ARNs.
 * Exports function names for WorkflowsStack and frontend env.
 *
 * IAM role strategy (mirrors helping-hands pattern):
 *   - lambdaRole: all utility functions — DynamoDB + SES + Bedrock
 *   - enrichmentRole: enrichment agent — DynamoDB + Bedrock only (no SES)
 *   - prioritizationRole: prioritization agent — DynamoDB + Bedrock
 */
import * as cdk from 'aws-cdk-lib';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { PythonLayerVersion } from '@aws-cdk/aws-lambda-python-alpha';
import { Construct } from 'constructs';
import { DatabaseStack } from './database-stack';
import * as path from 'path';

interface FunctionsStackProps extends cdk.StackProps {
  db: DatabaseStack;
  tier: string;
  models: { enrichment: string; prioritization: string };
  config: Record<string, unknown>;
}

export class FunctionsStack extends cdk.Stack {
  readonly submitIdeaFn: lambda.Function;
  readonly getCommentsFn: lambda.Function;
  readonly updateIdeaFn: lambda.Function;
  readonly updateContextFn: lambda.Function;
  readonly notifyFn: lambda.Function;
  readonly enrichmentAgentFn: lambda.Function;
  readonly lambdaRole: iam.Role;

  constructor(scope: Construct, id: string, props: FunctionsStackProps) {
    super(scope, id, props);

    const { db, tier, models, config } = props;
    const sesConfig = config.ses as { fromEmail: string };
    const limitsConfig = config.requestLimits as { maxDescriptionLength: number; cooldownMinutes: number };
    const sesIdentityArn = `arn:aws:ses:${this.region}:${this.account}:identity/${sesConfig.fromEmail}`;

    const allTables = [
      db.ideasTable,
      db.leadershipContextTable,
      db.ideaCommentsTable,
      db.scoringHistoryTable,
    ];

    // ── IAM Roles ─────────────────────────────────────────────────────────────

    this.lambdaRole = new iam.Role(this, 'LambdaRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
    });
    allTables.forEach(t => t.grantReadWriteData(this.lambdaRole));
    this.lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: ['ses:SendEmail', 'ses:SendRawEmail'],
      resources: [sesIdentityArn],
    }));
    this.lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: ['dynamodb:GetRecords', 'dynamodb:GetShardIterator', 'dynamodb:DescribeStream', 'dynamodb:ListStreams'],
      resources: [db.ideasTable.tableStreamArn!],
    }));

    const enrichmentRole = new iam.Role(this, 'EnrichmentRole', {
      assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
    });
    [db.ideasTable, db.leadershipContextTable, db.scoringHistoryTable].forEach(t => t.grantReadWriteData(enrichmentRole));
    const bedrockModelArns = [
      `arn:aws:bedrock:*::foundation-model/anthropic.claude-*-4-*`,
      `arn:aws:bedrock:*:${this.account}:inference-profile/us.anthropic.claude-*-4-*`,
    ];
    enrichmentRole.addToPolicy(new iam.PolicyStatement({
      actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
      resources: bedrockModelArns,
    }));

    // lambdaRole also needs Step Functions start-execution for submit_idea
    this.lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: ['states:StartExecution'],
      resources: [`arn:aws:states:${this.region}:${this.account}:stateMachine:IF-EnrichmentWorkflow`],
    }));
    // lambdaRole needs to invoke PrioritizationAgent Lambda (for update_context re-rank)
    this.lambdaRole.addToPolicy(new iam.PolicyStatement({
      actions: ['lambda:InvokeFunction'],
      resources: [`arn:aws:lambda:${this.region}:${this.account}:function:IF-PrioritizationAgent`],
    }));

    // ── Shared Layer (auto-bundled by CDK via Docker) ──────────────────────────

    const sharedLayer = new PythonLayerVersion(this, 'SharedLayer', {
      entry: path.join(__dirname, '..', 'layers', 'shared'),
      compatibleRuntimes: [lambda.Runtime.PYTHON_3_13],
      compatibleArchitectures: [lambda.Architecture.ARM_64],
      description: 'Idea Fairy shared utilities — pydantic-settings, powertools, xray',
    });

    const agentsLayer = new PythonLayerVersion(this, 'AgentsLayer', {
      entry: path.join(__dirname, '..', 'layers', 'agents'),
      compatibleRuntimes: [lambda.Runtime.PYTHON_3_13],
      compatibleArchitectures: [lambda.Architecture.ARM_64],
      description: 'Idea Fairy strands-agents core',
    });

    // ── Base Environment ──────────────────────────────────────────────────────

    const baseEnv: Record<string, string> = {
      IDEAS_TABLE: db.ideasTable.tableName,
      LEADERSHIP_CONTEXT_TABLE: db.leadershipContextTable.tableName,
      IDEA_COMMENTS_TABLE: db.ideaCommentsTable.tableName,
      SCORING_HISTORY_TABLE: db.scoringHistoryTable.tableName,
      SES_FROM_EMAIL: sesConfig.fromEmail,
      DEPLOYMENT_TIER: tier,
      POWERTOOLS_SERVICE_NAME: 'idea-fairy',
      POWERTOOLS_METRICS_NAMESPACE: 'IdeaFairy',
      ENRICHMENT_WORKFLOW_ARN: `arn:aws:states:${this.region}:${this.account}:stateMachine:IF-EnrichmentWorkflow`,
      COOLDOWN_MINUTES: String(limitsConfig.cooldownMinutes),
      MAX_DESCRIPTION_LENGTH: String(limitsConfig.maxDescriptionLength),
    };

    const fnDefaults = {
      runtime: lambda.Runtime.PYTHON_3_13,
      architecture: lambda.Architecture.ARM_64,
      layers: [sharedLayer],
      environment: baseEnv,
      logRetention: logs.RetentionDays.ONE_WEEK,
      timeout: cdk.Duration.seconds(30),
      memorySize: 256,
    };

    // ── Utility Functions ─────────────────────────────────────────────────────

    this.submitIdeaFn = new lambda.Function(this, 'SubmitIdeaFn', {
      ...fnDefaults,
      functionName: 'IF-SubmitIdea',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'functions', 'submit_idea')),
      handler: 'handler.handler',
      role: this.lambdaRole,
      description: 'Validate + rate-limit input, create stub Ideas item, start enrichment SFN',
    });

    this.getCommentsFn = new lambda.Function(this, 'GetCommentsFn', {
      ...fnDefaults,
      functionName: 'IF-GetComments',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'functions', 'get_comments')),
      handler: 'handler.handler',
      role: this.lambdaRole,
      description: 'Ownership-enforced comment read/write for users',
    });

    this.updateIdeaFn = new lambda.Function(this, 'UpdateIdeaFn', {
      ...fnDefaults,
      functionName: 'IF-UpdateIdea',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'functions', 'update_idea')),
      handler: 'handler.handler',
      role: this.lambdaRole,
      description: 'Admin status / notes / timeline / priority override updates',
    });

    this.updateContextFn = new lambda.Function(this, 'UpdateContextFn', {
      ...fnDefaults,
      functionName: 'IF-UpdateContext',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'functions', 'update_context')),
      handler: 'handler.handler',
      role: this.lambdaRole,
      environment: {
        ...baseEnv,
        PRIORITIZATION_FUNCTION_NAME: 'IF-PrioritizationAgent',
      },
      description: 'Save leadership context + update CONFIG pointer + invoke prioritization re-rank',
      timeout: cdk.Duration.seconds(60),
    });

    this.notifyFn = new lambda.Function(this, 'NotifyFn', {
      ...fnDefaults,
      functionName: 'IF-Notify',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'functions', 'notify')),
      handler: 'handler.handler',
      role: this.lambdaRole,
      description: 'SES notifications triggered by DynamoDB Streams on Ideas table',
    });

    // ── Enrichment Agent (Lambda + Strands) ───────────────────────────────────

    this.enrichmentAgentFn = new lambda.Function(this, 'EnrichmentAgentFn', {
      functionName: 'IF-EnrichmentAgent',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'agents', 'idea_enrichment')),
      handler: 'handler.handler',
      runtime: lambda.Runtime.PYTHON_3_13,
      architecture: lambda.Architecture.ARM_64,
      layers: [sharedLayer, agentsLayer],
      role: enrichmentRole,
      environment: {
        ...baseEnv,
        ENRICHMENT_MODEL: models.enrichment,
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
      timeout: cdk.Duration.seconds(120),
      memorySize: 512,
      description: 'Strands agent — enriches plain English pain points into structured ideas',
    });

    // ── Prioritization Agent (Lambda + Strands) ───────────────────────────────

    const prioritizationAgentFn = new lambda.Function(this, 'PrioritizationAgentFn', {
      functionName: 'IF-PrioritizationAgent',
      code: lambda.Code.fromAsset(path.join(__dirname, '..', '..', '..', 'apps', 'agents', 'prioritization')),
      handler: 'handler.handler',
      runtime: lambda.Runtime.PYTHON_3_13,
      architecture: lambda.Architecture.ARM_64,
      layers: [sharedLayer, agentsLayer],
      role: enrichmentRole,
      environment: {
        ...baseEnv,
        PRIORITIZATION_MODEL: models.prioritization,
      },
      logRetention: logs.RetentionDays.ONE_WEEK,
      timeout: cdk.Duration.seconds(300),
      memorySize: 512,
      description: 'Strands agent — scores and ranks all active ideas against leadership context',
    });

    // ── DynamoDB Stream → Notify ──────────────────────────────────────────────

    const notifyDlq = new sqs.Queue(this, 'NotifyDLQ', {
      queueName: 'IF-Notify-DLQ',
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
    });

    this.notifyFn.addEventSource(new lambdaEventSources.DynamoEventSource(db.ideasTable, {
      startingPosition: lambda.StartingPosition.LATEST,
      batchSize: 10,
      bisectBatchOnError: true,
      retryAttempts: 2,
      onFailure: new lambdaEventSources.SqsDlq(notifyDlq),
    }));

    // Alarm when messages land in the DLQ
    const dlqAlarm = new cloudwatch.Alarm(this, 'NotifyDLQAlarm', {
      alarmName: 'IF-Notify-DLQ-Messages',
      metric: notifyDlq.metricApproximateNumberOfMessagesVisible({ period: cdk.Duration.minutes(5) }),
      threshold: 0,
      evaluationPeriods: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      alarmDescription: 'Failed notification events in DLQ',
    });
    dlqAlarm.addAlarmAction(new cwActions.SnsAction(db.alarmTopic));

    // ── CloudWatch Alarms ─────────────────────────────────────────────────────
    // Error rate > 5% over 5 min + P99 duration > 80% of timeout, per function.

    const addLambdaAlarms = (fn: lambda.Function, id: string) => {
      const errorRate = new cloudwatch.MathExpression({
        expression: 'errors / MAX([errors, invocations]) * 100',
        usingMetrics: {
          errors: fn.metricErrors({ period: cdk.Duration.minutes(5) }),
          invocations: fn.metricInvocations({ period: cdk.Duration.minutes(5) }),
        },
      });
      const errorAlarm = new cloudwatch.Alarm(this, `${id}ErrorRateAlarm`, {
        alarmName: `IF-${fn.functionName}-ErrorRate`,
        metric: errorRate,
        threshold: 5,
        evaluationPeriods: 1,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: `Error rate > 5% for ${fn.functionName}`,
      });
      errorAlarm.addAlarmAction(new cwActions.SnsAction(db.alarmTopic));

      const durationAlarm = new cloudwatch.Alarm(this, `${id}DurationAlarm`, {
        alarmName: `IF-${fn.functionName}-P99Duration`,
        metric: fn.metricDuration({ statistic: 'p99', period: cdk.Duration.minutes(5) }),
        threshold: fn.timeout!.toMilliseconds() * 0.8,
        evaluationPeriods: 3,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: `P99 duration > 80% of timeout for ${fn.functionName}`,
      });
      durationAlarm.addAlarmAction(new cwActions.SnsAction(db.alarmTopic));
    };

    addLambdaAlarms(this.submitIdeaFn, 'SubmitIdea');
    addLambdaAlarms(this.getCommentsFn, 'GetComments');
    addLambdaAlarms(this.updateIdeaFn, 'UpdateIdea');
    addLambdaAlarms(this.updateContextFn, 'UpdateContext');
    addLambdaAlarms(this.notifyFn, 'Notify');
    addLambdaAlarms(this.enrichmentAgentFn, 'EnrichmentAgent');
    addLambdaAlarms(prioritizationAgentFn, 'PrioritizationAgent');

    // ── Stack Outputs ─────────────────────────────────────────────────────────

    new cdk.CfnOutput(this, 'SubmitIdeaFnName', { value: this.submitIdeaFn.functionName, exportName: 'IF-SubmitIdeaFn' });
    new cdk.CfnOutput(this, 'GetCommentsFnName', { value: this.getCommentsFn.functionName, exportName: 'IF-GetCommentsFn' });
    new cdk.CfnOutput(this, 'UpdateIdeaFnName', { value: this.updateIdeaFn.functionName, exportName: 'IF-UpdateIdeaFn' });
    new cdk.CfnOutput(this, 'UpdateContextFnName', { value: this.updateContextFn.functionName, exportName: 'IF-UpdateContextFn' });
    new cdk.CfnOutput(this, 'EnrichmentAgentFnName', { value: this.enrichmentAgentFn.functionName, exportName: 'IF-EnrichmentAgentFn' });
  }
}
