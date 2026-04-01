/**
 * Tests for utils/api.ts — all exported functions.
 * AWS SDK clients and Amplify auth are fully mocked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mock Amplify auth ─────────────────────────────────────────────────────────
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn().mockResolvedValue({ credentials: { accessKeyId: 'test' } }),
}))

// ── Mock AWS SDK clients ──────────────────────────────────────────────────────
const mockDdbSend = vi.hoisted(() => vi.fn())
const mockLambdaSend = vi.hoisted(() => vi.fn())

vi.mock('@aws-sdk/client-dynamodb', () => ({
  DynamoDBClient: vi.fn().mockImplementation(function () { return {} }),
}))

vi.mock('@aws-sdk/lib-dynamodb', () => ({
  DynamoDBDocumentClient: { from: vi.fn().mockReturnValue({ send: mockDdbSend }) },
  QueryCommand: vi.fn().mockImplementation(function (input: unknown) { return { input } }),
  GetCommand: vi.fn().mockImplementation(function (input: unknown) { return { input } }),
  PutCommand: vi.fn().mockImplementation(function (input: unknown) { return { input } }),
  ScanCommand: vi.fn().mockImplementation(function (input: unknown) { return { input } }),
}))

vi.mock('@aws-sdk/client-lambda', () => ({
  LambdaClient: vi.fn().mockImplementation(function () { return { send: mockLambdaSend } }),
  InvokeCommand: vi.fn().mockImplementation(function (input: unknown) { return { input } }),
}))

import {
  submitIdea,
  getMyIdeas,
  getIdeasByStatus,
  updateIdea,
  getComments,
  postComment,
  getActiveContext,
  saveContext,
  getScoringHistory,
} from '../utils/api'

beforeEach(() => {
  vi.clearAllMocks()
})

// ── Helper: encode Lambda response payload ────────────────────────────────────
function lambdaPayload(body: object): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(body))
}

// ── submitIdea ────────────────────────────────────────────────────────────────

describe('submitIdea', () => {
  it('invokes Lambda and returns ideaId', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 200, ideaId: 'idea-1' }) })
    const result = await submitIdea({ submitterId: 'u1', submitterEmail: 'a@b.com', submitterName: 'Alice', rawPainPoint: 'pain' })
    expect(result.ideaId).toBe('idea-1')
  })

  it('throws when Lambda returns 4xx', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 400, error: 'Bad input' }) })
    await expect(submitIdea({ submitterId: 'u1', submitterEmail: '', submitterName: '', rawPainPoint: '' }))
      .rejects.toThrow('Bad input')
  })

  it('throws with default message when error field is absent', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 500 }) })
    await expect(submitIdea({ submitterId: 'u1', submitterEmail: '', submitterName: '', rawPainPoint: '' }))
      .rejects.toThrow('Lambda invocation failed')
  })
})

// ── getMyIdeas ────────────────────────────────────────────────────────────────

describe('getMyIdeas', () => {
  it('queries SubmitterIndex and returns items', async () => {
    mockDdbSend.mockResolvedValue({ Items: [{ ideaId: 'idea-1' }] })
    const result = await getMyIdeas('user-1')
    expect(result).toHaveLength(1)
  })

  it('returns empty array when Items is undefined', async () => {
    mockDdbSend.mockResolvedValue({})
    const result = await getMyIdeas('user-1')
    expect(result).toEqual([])
  })
})

// ── getIdeasByStatus ──────────────────────────────────────────────────────────

describe('getIdeasByStatus', () => {
  it('queries StatusIndex and returns items', async () => {
    mockDdbSend.mockResolvedValue({ Items: [{ ideaId: 'idea-2', status: 'submitted' }] })
    const result = await getIdeasByStatus('submitted')
    expect(result).toHaveLength(1)
  })

  it('returns empty array when no items', async () => {
    mockDdbSend.mockResolvedValue({ Items: [] })
    const result = await getIdeasByStatus('done')
    expect(result).toEqual([])
  })

  it('returns empty array when Items is undefined', async () => {
    mockDdbSend.mockResolvedValue({})
    const result = await getIdeasByStatus('done')
    expect(result).toEqual([])
  })
})

// ── updateIdea ────────────────────────────────────────────────────────────────

describe('updateIdea', () => {
  it('invokes update Lambda and returns result', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 200, idea: { ideaId: 'idea-1' } }) })
    const result = await updateIdea({ ideaId: 'idea-1', status: 'done' })
    expect((result as any).idea.ideaId).toBe('idea-1')
  })
})

// ── getComments ───────────────────────────────────────────────────────────────

describe('getComments', () => {
  it('invokes get_comments Lambda with read action and returns comments', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 200, comments: [{ commentId: 'c1' }] }) })
    const result = await getComments('idea-1', 'user-1', 'user')
    expect(result).toHaveLength(1)
  })
})

// ── postComment ───────────────────────────────────────────────────────────────

describe('postComment', () => {
  it('invokes get_comments Lambda with write action', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 200, comment: { commentId: 'c2' } }) })
    const result = await postComment({ ideaId: 'idea-1', callerId: 'u1', callerRole: 'admin', authorName: 'Admin', content: 'Note' })
    expect((result as any).comment.commentId).toBe('c2')
  })
})

// ── getActiveContext ──────────────────────────────────────────────────────────

describe('getActiveContext', () => {
  it('returns null when CONFIG item has no activeContextId', async () => {
    mockDdbSend.mockResolvedValue({ Item: { contextId: 'CONFIG' } })
    const result = await getActiveContext()
    expect(result).toBeNull()
  })

  it('returns null when CONFIG item is absent', async () => {
    mockDdbSend.mockResolvedValue({})
    const result = await getActiveContext()
    expect(result).toBeNull()
  })

  it('fetches and returns the active context item', async () => {
    const contextItem = { contextId: 'ctx-1', kpis: [] }
    mockDdbSend
      .mockResolvedValueOnce({ Item: { contextId: 'CONFIG', activeContextId: 'ctx-1' } })
      .mockResolvedValueOnce({ Item: contextItem })
    const result = await getActiveContext()
    expect(result).toEqual(contextItem)
  })

  it('returns null when context item is missing', async () => {
    mockDdbSend
      .mockResolvedValueOnce({ Item: { contextId: 'CONFIG', activeContextId: 'ctx-missing' } })
      .mockResolvedValueOnce({})
    const result = await getActiveContext()
    expect(result).toBeNull()
  })
})

// ── saveContext ───────────────────────────────────────────────────────────────

describe('saveContext', () => {
  it('invokes update_context Lambda and returns contextId and version', async () => {
    mockLambdaSend.mockResolvedValue({ Payload: lambdaPayload({ statusCode: 200, contextId: 'ctx-new', version: 2 }) })
    const result = await saveContext({ kpis: [], initiatives: [], priorityWeights: {}, planningWindow: 'Q2', notes: '', createdBy: 'u1' })
    expect(result.contextId).toBe('ctx-new')
    expect(result.version).toBe(2)
  })
})

// ── getScoringHistory ─────────────────────────────────────────────────────────

describe('getScoringHistory', () => {
  it('scans ScoringHistory table and sorts by createdAt descending', async () => {
    const items = [
      { runId: 'r1', createdAt: 1000 },
      { runId: 'r2', createdAt: 3000 },
      { runId: 'r3', createdAt: 2000 },
    ]
    mockDdbSend.mockResolvedValue({ Items: items })
    const result = await getScoringHistory() as any[]
    expect(result[0].runId).toBe('r2')
    expect(result[1].runId).toBe('r3')
    expect(result[2].runId).toBe('r1')
  })

  it('returns empty array when no items', async () => {
    mockDdbSend.mockResolvedValue({})
    const result = await getScoringHistory()
    expect(result).toEqual([])
  })
})
