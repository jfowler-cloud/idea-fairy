import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SubmitIdea from '../components/SubmitIdea'

// scrollIntoView is not implemented in jsdom
window.HTMLElement.prototype.scrollIntoView = vi.fn()

vi.mock('../utils/api', () => ({
  submitIdea: vi.fn(),
}))

vi.mock('../config/amplify', () => ({
  awsConfig: { region: 'us-east-1' },
}))

vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: vi.fn().mockResolvedValue({
    credentials: { accessKeyId: 'test', secretAccessKey: 'test', sessionToken: 'test' },
  }),
}))

// Mock Cloudscape Button so onClick fires reliably in jsdom
vi.mock('@cloudscape-design/components/button', () => ({
  default: ({ children, onClick, loading, disabled }: any) => (
    <button onClick={onClick} disabled={disabled || loading} data-loading={loading}>{children}</button>
  ),
}))

// Mock Cloudscape Textarea so onChange/onKeyDown fire reliably
vi.mock('@cloudscape-design/components/textarea', () => ({
  default: ({ value, onChange, onKeyDown, placeholder, disabled, rows }: any) => (
    <textarea
      value={value}
      onChange={e => onChange({ detail: { value: e.target.value } })}
      onKeyDown={e => onKeyDown?.({ detail: { key: e.key, shiftKey: e.shiftKey }, preventDefault: () => e.preventDefault() })}
      placeholder={placeholder}
      disabled={disabled}
      rows={rows}
    />
  ),
}))

// Configurable mock send function — tests override this per-test
let mockSend = vi.fn().mockResolvedValue({ body: (async function* () {})() })

vi.mock('@aws-sdk/client-bedrock-runtime', () => {
  class MockBedrockRuntimeClient {
    send(...args: any[]) { return mockSend(...args) }
  }
  class MockInvokeModelWithResponseStreamCommand {
    constructor(public params: any) {}
  }
  return {
    BedrockRuntimeClient: MockBedrockRuntimeClient,
    InvokeModelWithResponseStreamCommand: MockInvokeModelWithResponseStreamCommand,
  }
})

import { submitIdea } from '../utils/api'
const mockSubmitIdea = vi.mocked(submitIdea)

const defaultProps = { userId: 'user-1', userEmail: 'user@example.com', userName: 'Alice' }

function makeStreamChunk(text: string) {
  return { chunk: { bytes: new TextEncoder().encode(JSON.stringify({ type: 'content_block_delta', delta: { text } })) } }
}

function makePreviewStream(extra = '') {
  const jsonLine = `{"title":"Test","description":"desc","category":"tooling","effort":"small","impactScore":80,"urgencyScore":70,"affectedTeams":[],"timeSaved":"1h","tags":[]}${extra}`
  async function* gen() { yield makeStreamChunk(jsonLine) }
  mockSend.mockResolvedValue({ body: gen() })
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSend = vi.fn().mockResolvedValue({ body: (async function* () {})() })
})

describe('SubmitIdea', () => {
  it('renders the chat textarea and Send button', () => {
    render(<SubmitIdea {...defaultProps} />)
    expect(screen.getByRole('button', { name: /send/i })).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/describe your pain point/i)).toBeInTheDocument()
  })

  it('Send button is disabled when input is empty', () => {
    render(<SubmitIdea {...defaultProps} />)
    expect(screen.getByRole('button', { name: /send/i })).toBeDisabled()
  })

  it('Send button is enabled when input has text', async () => {
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    expect(screen.getByRole('button', { name: /send/i })).not.toBeDisabled()
  })

  it('shows empty state prompt when no messages', () => {
    render(<SubmitIdea {...defaultProps} />)
    expect(screen.getByText(/start by describing a pain point/i)).toBeInTheDocument()
  })

  it('Submit Idea button not visible before any message', () => {
    render(<SubmitIdea {...defaultProps} />)
    expect(screen.queryByRole('button', { name: /submit idea/i })).not.toBeInTheDocument()
  })

  it('shows preview panel after streaming response with JSON', async () => {
    makePreviewStream()
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /submit idea/i })).toBeInTheDocument())
    expect(screen.getByText('Test')).toBeInTheDocument()
  })

  it('shows success alert after successful submission', async () => {
    makePreviewStream()
    mockSubmitIdea.mockResolvedValue({ ideaId: 'idea-abc' })
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => screen.getByRole('button', { name: /submit idea/i }))
    await userEvent.click(screen.getByRole('button', { name: /submit idea/i }))
    await waitFor(() => expect(screen.getByText(/idea-abc/i)).toBeInTheDocument())
  })

  it('shows error alert on submission failure', async () => {
    makePreviewStream()
    mockSubmitIdea.mockRejectedValue(new Error('Rate limited'))
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => screen.getByRole('button', { name: /submit idea/i }))
    await userEvent.click(screen.getByRole('button', { name: /submit idea/i }))
    await waitFor(() => expect(screen.getByText(/rate limited/i)).toBeInTheDocument())
  })

  it('shows fallback error message when error has no message', async () => {
    makePreviewStream()
    mockSubmitIdea.mockRejectedValue({})
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => screen.getByRole('button', { name: /submit idea/i }))
    await userEvent.click(screen.getByRole('button', { name: /submit idea/i }))
    await waitFor(() => expect(screen.getByText(/submission failed/i)).toBeInTheDocument())
  })

  it('shows error when Bedrock streaming fails', async () => {
    mockSend.mockRejectedValue(new Error('Bedrock error'))
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(screen.getByText(/bedrock error/i)).toBeInTheDocument())
  })

  it('does not call submitIdea when no preview exists', () => {
    render(<SubmitIdea {...defaultProps} />)
    expect(screen.queryByRole('button', { name: /submit idea/i })).not.toBeInTheDocument()
    expect(mockSubmitIdea).not.toHaveBeenCalled()
  })

  it('shows affected teams badges when preview has affectedTeams', async () => {
    const json = '{"title":"Test","description":"desc","category":"tooling","effort":"small","impactScore":80,"urgencyScore":70,"affectedTeams":["Platform","DevOps"],"timeSaved":"1h","tags":[]}'
    async function* gen() { yield makeStreamChunk(json) }
    mockSend.mockResolvedValue({ body: gen() })
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(screen.getByText('Platform')).toBeInTheDocument())
    expect(screen.getByText('DevOps')).toBeInTheDocument()
  })

  it('shows tag badges when preview has tags', async () => {
    const json = '{"title":"Test","description":"desc","category":"tooling","effort":"small","impactScore":80,"urgencyScore":70,"affectedTeams":[],"timeSaved":"1h","tags":["ci","automation"]}'
    async function* gen() { yield makeStreamChunk(json) }
    mockSend.mockResolvedValue({ body: gen() })
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(screen.getByText('#ci')).toBeInTheDocument())
    expect(screen.getByText('#automation')).toBeInTheDocument()
  })

  it('shows preview without timeSaved when absent', async () => {
    const json = '{"title":"Test","description":"desc","category":"tooling","effort":"small","impactScore":80,"urgencyScore":70,"affectedTeams":[],"tags":[]}'
    async function* gen() { yield makeStreamChunk(json) }
    mockSend.mockResolvedValue({ body: gen() })
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(screen.getByText('Test')).toBeInTheDocument())
  })

  it('handles stream response with no JSON (parsePreview returns null)', async () => {
    const plainText = 'This is just a plain text response with no JSON'
    async function* gen() { yield makeStreamChunk(plainText) }
    mockSend.mockResolvedValue({ body: gen() })
    render(<SubmitIdea {...defaultProps} />)
    await userEvent.type(screen.getByPlaceholderText(/describe your pain point/i), 'Deploy is slow')
    await userEvent.click(screen.getByRole('button', { name: /send/i }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /submit idea/i })).not.toBeInTheDocument())
  })

  it('handles Enter key to send message', async () => {
    makePreviewStream()
    render(<SubmitIdea {...defaultProps} />)
    const textarea = screen.getByPlaceholderText(/describe your pain point/i)
    await userEvent.type(textarea, 'Deploy is slow')
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false })
    await waitFor(() => expect(mockSend).toHaveBeenCalled())
  })
})
