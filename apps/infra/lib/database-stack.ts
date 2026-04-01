/**
 * DatabaseStack — DynamoDB tables, Cognito, Secrets Manager, S3/CloudFront.
 *
 * Deployed first. All downstream stacks reference resources exported here.
 */
import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import { Construct } from 'constructs';

export class DatabaseStack extends cdk.Stack {
  // Cognito
  readonly userPool: cognito.UserPool;
  readonly userPoolClient: cognito.UserPoolClient;
  readonly identityPool: cognito.CfnIdentityPool;

  // Tables
  readonly ideasTable: dynamodb.Table;
  readonly leadershipContextTable: dynamodb.Table;
  readonly ideaCommentsTable: dynamodb.Table;
  readonly scoringHistoryTable: dynamodb.Table;

  // Hosting
  readonly hostingBucket: s3.Bucket;
  readonly distribution: cloudfront.Distribution;

  // Monitoring
  readonly alarmTopic: sns.Topic;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ── Cognito ───────────────────────────────────────────────────────────────

    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'IdeaFairyUsers',
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      selfSignUpEnabled: false,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    new cognito.CfnUserPoolGroup(this, 'UsersGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'users',
    });
    new cognito.CfnUserPoolGroup(this, 'AdminsGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'admins',
    });
    new cognito.CfnUserPoolGroup(this, 'LeadershipGroup', {
      userPoolId: this.userPool.userPoolId,
      groupName: 'leadership',
    });

    this.userPoolClient = this.userPool.addClient('WebClient', {
      userPoolClientName: 'IdeaFairyWebClient',
      authFlows: { userPassword: true, userSrp: true },
      preventUserExistenceErrors: true,
    });

    this.identityPool = new cognito.CfnIdentityPool(this, 'IdentityPool', {
      identityPoolName: 'IdeaFairyIdentityPool',
      allowUnauthenticatedIdentities: false,
      cognitoIdentityProviders: [{
        clientId: this.userPoolClient.userPoolClientId,
        providerName: this.userPool.userPoolProviderName,
      }],
    });

    // ── DynamoDB Tables ───────────────────────────────────────────────────────

    this.ideasTable = new dynamodb.Table(this, 'IdeasTable', {
      tableName: 'IF-Ideas',
      partitionKey: { name: 'ideaId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      pointInTimeRecovery: true,
      stream: dynamodb.StreamViewType.NEW_AND_OLD_IMAGES,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });
    // SubmitterIndex: powers "My Ideas" dashboard
    this.ideasTable.addGlobalSecondaryIndex({
      indexName: 'SubmitterIndex',
      partitionKey: { name: 'submitterId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'createdAt', type: dynamodb.AttributeType.NUMBER },
    });
    // StatusIndex: admin queries by status; client sorts by priorityScore
    this.ideasTable.addGlobalSecondaryIndex({
      indexName: 'StatusIndex',
      partitionKey: { name: 'status', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'createdAt', type: dynamodb.AttributeType.NUMBER },
    });

    this.leadershipContextTable = new dynamodb.Table(this, 'LeadershipContextTable', {
      tableName: 'IF-LeadershipContext',
      partitionKey: { name: 'contextId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    this.ideaCommentsTable = new dynamodb.Table(this, 'IdeaCommentsTable', {
      tableName: 'IF-IdeaComments',
      partitionKey: { name: 'ideaId', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'commentId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    this.scoringHistoryTable = new dynamodb.Table(this, 'ScoringHistoryTable', {
      tableName: 'IF-ScoringHistory',
      partitionKey: { name: 'runId', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      encryption: dynamodb.TableEncryption.AWS_MANAGED,
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ── S3 + CloudFront ───────────────────────────────────────────────────────

    this.hostingBucket = new s3.Bucket(this, 'HostingBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const oac = new cloudfront.S3OriginAccessControl(this, 'OAC', {
      description: 'OAC for Idea Fairy frontend',
    });

    this.distribution = new cloudfront.Distribution(this, 'Distribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.hostingBucket, {
          originAccessControl: oac,
        }),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      defaultRootObject: 'index.html',
      errorResponses: [
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: '/index.html', ttl: cdk.Duration.minutes(5) },
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: '/index.html', ttl: cdk.Duration.minutes(5) },
      ],
    });

    // ── Monitoring ────────────────────────────────────────────────────────────

    this.alarmTopic = new sns.Topic(this, 'AlarmTopic', {
      topicName: 'IF-Alarms',
      displayName: 'Idea Fairy Alarms',
    });

    // DynamoDB throttle alarms — alert on any throttle (> 0 over 1 min)
    const tables: Record<string, dynamodb.Table> = {
      Ideas: this.ideasTable,
      LeadershipContext: this.leadershipContextTable,
      IdeaComments: this.ideaCommentsTable,
      ScoringHistory: this.scoringHistoryTable,
    };
    for (const [name, table] of Object.entries(tables)) {
      const alarm = new cloudwatch.Alarm(this, `${name}ThrottleAlarm`, {
        alarmName: `IF-${name}-DynamoThrottle`,
        metric: table.metricThrottledRequests({ period: cdk.Duration.minutes(1) }),
        threshold: 0,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: `DynamoDB throttled requests on IF-${name}`,
      });
      alarm.addAlarmAction(new cwActions.SnsAction(this.alarmTopic));
    }

    // ── CloudFront Error Alarms ───────────────────────────────────────────────

    const cf5xxAlarm = new cloudwatch.Alarm(this, 'CloudFront5xxAlarm', {
      alarmName: 'IF-CloudFront-5xxErrorRate',
      metric: this.distribution.metricTotalErrorRate({ period: cdk.Duration.minutes(5) }),
      threshold: 5,
      evaluationPeriods: 2,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      alarmDescription: 'CloudFront 5xx error rate > 5%',
    });
    cf5xxAlarm.addAlarmAction(new cwActions.SnsAction(this.alarmTopic));

    const cf4xxAlarm = new cloudwatch.Alarm(this, 'CloudFront4xxAlarm', {
      alarmName: 'IF-CloudFront-4xxErrorRate',
      metric: this.distribution.metric4xxErrorRate({ period: cdk.Duration.minutes(5) }),
      threshold: 15,
      evaluationPeriods: 3,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      alarmDescription: 'CloudFront 4xx error rate > 15%',
    });
    cf4xxAlarm.addAlarmAction(new cwActions.SnsAction(this.alarmTopic));

    // ── Budget Alarm ($25/mo, alert at 80%) ───────────────────────────────────

    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'idea-fairy-monthly',
        budgetLimit: { amount: 25, unit: 'USD' },
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        costFilters: { TagKeyValue: ['user:Project$IdeaFairy'] },
      },
      notificationsWithSubscribers: [{
        notification: {
          comparisonOperator: 'GREATER_THAN',
          notificationType: 'ACTUAL',
          threshold: 80,
          thresholdType: 'PERCENTAGE',
        },
        subscribers: [{
          address: this.alarmTopic.topicArn,
          subscriptionType: 'SNS',
        }],
      }],
    });

    // ── Stack Outputs ─────────────────────────────────────────────────────────

    new cdk.CfnOutput(this, 'UserPoolId', { value: this.userPool.userPoolId, exportName: 'IF-UserPoolId' });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: this.userPoolClient.userPoolClientId, exportName: 'IF-UserPoolClientId' });
    new cdk.CfnOutput(this, 'IdentityPoolId', { value: this.identityPool.ref, exportName: 'IF-IdentityPoolId' });
    new cdk.CfnOutput(this, 'DistributionDomain', { value: this.distribution.distributionDomainName, exportName: 'IF-DistributionDomain' });
    new cdk.CfnOutput(this, 'IdeasTableName', { value: this.ideasTable.tableName, exportName: 'IF-IdeasTable' });
    new cdk.CfnOutput(this, 'LeadershipContextTableName', { value: this.leadershipContextTable.tableName, exportName: 'IF-LeadershipContextTable' });
    new cdk.CfnOutput(this, 'IdeaCommentsTableName', { value: this.ideaCommentsTable.tableName, exportName: 'IF-IdeaCommentsTable' });
    new cdk.CfnOutput(this, 'ScoringHistoryTableName', { value: this.scoringHistoryTable.tableName, exportName: 'IF-ScoringHistoryTable' });
  }
}
