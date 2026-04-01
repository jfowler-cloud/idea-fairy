/**
 * Typed AWS SDK helpers — DynamoDB direct access + Lambda invocations.
 * All calls use Cognito identity pool credentials scoped to the user's role.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, QueryCommand, GetCommand } from '@aws-sdk/lib-dynamodb'
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda'
import { fetchAuthSession } from 'aws-amplify/auth'
import { awsConfig } from '../config/amplify'
import type { Idea, ScoringRun } from '../types'

async function getCredentials() {
  const session = await fetchAuthSession()
  return session.credentials
}

async function getDdbClient() {
  const credentials = await getCredentials()
  const client = new DynamoDBClient({ region: awsConfig.region, credentials })
  return DynamoDBDocumentClient.from(client)
}

async function getLambdaClient() {
  const credentials = await getCredentials()
  return new LambdaClient({ region: awsConfig.region, credentials })
}

async function invokeLambda<T>(functionName: string, payload: unknown): Promise<T> {
  const client = await getLambdaClient()
  const response = await client.send(new InvokeCommand({
    FunctionName: functionName,
    Payload: JSON.stringify(payload),
  }))
  const body = JSON.parse(new TextDecoder().decode(response.Payload))
  if (body.statusCode && body.statusCode >= 400) {
    throw new Error(body.error || 'Lambda invocation failed')
  }
  return body
}

// ── Ideas ─────────────────────────────────────────────────────────────────────

export async function submitIdea(payload: {
  submitterId: string
  submitterEmail: string
  submitterName: string
  rawPainPoint: string
  refinedTitle?: string
  refinedDescription?: string
  category?: string
  effort?: string
  impactScore?: number
  urgencyScore?: number
  affectedTeams?: string[]
  estimatedTimeSaved?: string
  alignmentTags?: string[]
}): Promise<{ ideaId: string }> {
  return invokeLambda(awsConfig.functions.submitIdea, payload)
}

export async function getMyIdeas(submitterId: string): Promise<Idea[]> {
  const ddb = await getDdbClient()
  const result = await ddb.send(new QueryCommand({
    TableName: awsConfig.tables.ideas,
    IndexName: 'SubmitterIndex',
    KeyConditionExpression: 'submitterId = :sid',
    ExpressionAttributeValues: { ':sid': submitterId },
    ScanIndexForward: false,
  }))
  return (result.Items ?? []) as Idea[]
}

export async function getIdeasByStatus(status: string): Promise<Idea[]> {
  const ddb = await getDdbClient()
  const result = await ddb.send(new QueryCommand({
    TableName: awsConfig.tables.ideas,
    IndexName: 'StatusIndex',
    KeyConditionExpression: '#st = :status',
    ExpressionAttributeNames: { '#st': 'status' },
    ExpressionAttributeValues: { ':status': status },
  }))
  return (result.Items ?? []) as Idea[]
}

export async function updateIdea(payload: {
  ideaId: string
  status?: string
  adminNotes?: string
  estimatedTimeline?: string
  priorityOverride?: number
  rejectionReason?: string
  duplicateOf?: string
}): Promise<unknown> {
  return invokeLambda(awsConfig.functions.updateIdea, payload)
}

// ── Comments ──────────────────────────────────────────────────────────────────

export async function getComments(ideaId: string, callerId: string, callerRole: string): Promise<unknown[]> {
  const result = await invokeLambda<{ comments: unknown[] }>(awsConfig.functions.getComments, {
    action: 'read',
    ideaId,
    callerId,
    callerRole,
  })
  return result.comments
}

export async function postComment(payload: {
  ideaId: string
  callerId: string
  callerRole: string
  authorName: string
  content: string
  isAdminNote?: boolean
}): Promise<unknown> {
  return invokeLambda(awsConfig.functions.getComments, { action: 'write', ...payload })
}

// ── Leadership Context ────────────────────────────────────────────────────────

export async function getActiveContext(): Promise<unknown | null> {
  const ddb = await getDdbClient()
  const config = await ddb.send(new GetCommand({
    TableName: awsConfig.tables.leadershipContext,
    Key: { contextId: 'CONFIG' },
  }))
  if (!config.Item?.activeContextId) return null
  const context = await ddb.send(new GetCommand({
    TableName: awsConfig.tables.leadershipContext,
    Key: { contextId: config.Item.activeContextId },
  }))
  return context.Item ?? null
}

export async function saveContext(payload: {
  kpis: unknown[]
  initiatives: unknown[]
  priorityWeights: Record<string, number>
  planningWindow: string
  notes: string
  createdBy: string
}): Promise<{ contextId: string; version: number }> {
  return invokeLambda(awsConfig.functions.updateContext, payload)
}

// ── Scoring History ───────────────────────────────────────────────────────────

export async function getScoringHistory(): Promise<ScoringRun[]> {
  const ddb = await getDdbClient()
  // ScoringHistory has no GSI — scan is acceptable for an audit table with 90-day TTL
  const { ScanCommand } = await import('@aws-sdk/lib-dynamodb')
  const result = await ddb.send(new ScanCommand({ TableName: awsConfig.tables.scoringHistory }))
  const items = (result.Items ?? []) as ScoringRun[]
  return items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
}
