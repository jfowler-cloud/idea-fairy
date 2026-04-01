import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

vi.mock('../utils/api', () => ({
  submitIdea: vi.fn(),
  saveContext: vi.fn(),
  updateIdea: vi.fn(),
}))

vi.mock('@cloudscape-design/components/modal', () => ({
  default: ({ visible, children, header, footer, onDismiss }: any) =>
    visible ? (
      <div data-testid="modal">
        <div data-testid="modal-header">{header}</div>
        <div data-testid="modal-body">{children}</div>
        <div data-testid="modal-footer">{footer}</div>
        <button data-testid="modal-dismiss" onClick={onDismiss}>×</button>
      </div>
    ) : null,
}))

vi.mock('@cloudscape-design/components/button', () => ({
  default: ({ children, onClick, loading, disabled, variant }: any) => (
    <button onClick={onClick} disabled={disabled || loading} data-variant={variant}>
      {loading ? 'Loading…' : children}
    </button>
  ),
}))

vi.mock('@cloudscape-design/components/status-indicator', () => ({
  default: ({ children, type }: any) => <span data-type={type}>{children}</span>,
}))

vi.mock('@cloudscape-design/components/space-between', () => ({
  default: ({ children }: any) => <div>{children}</div>,
}))

vi.mock('@cloudscape-design/components/box', () => ({
  default: ({ children, float, color }: any) => <div data-float={float} data-color={color}>{children}</div>,
}))

import { submitIdea, saveContext, updateIdea } from '../utils/api'
import RunDemo from '../components/RunDemo'

const mockSubmitIdea = vi.mocked(submitIdea)
const mockSaveContext = vi.mocked(saveContext)
const mockUpdateIdea = vi.mocked(updateIdea)

const defaultProps = {
  visible: true,
  onDismiss: vi.fn(),
  userId: 'user-1',
  userEmail: 'demo@example.com',
}

beforeEach(() => {
  vi.clearAllMocks()
  mockSaveContext.mockResolvedValue({ contextId: 'ctx-1', version: 1 })
  mockSubmitIdea.mockImplementation(async (_p) => ({ ideaId: `idea-${Math.random().toString(36).slice(2)}` }))
  mockUpdateIdea.mockResolvedValue({})
})

describe('RunDemo', () => {
  it('renders nothing when not visible', () => {
    render(<RunDemo {...defaultProps} visible={false} />)
    expect(screen.queryByTestId('modal')).not.toBeInTheDocument()
  })

  it('renders modal with header when visible', () => {
    render(<RunDemo {...defaultProps} />)
    expect(screen.getByTestId('modal')).toBeInTheDocument()
    expect(screen.getByTestId('modal-header')).toHaveTextContent('▶ Run Demo')
  })

  it('shows description text', () => {
    render(<RunDemo {...defaultProps} />)
    expect(screen.getByText(/seeds the app/i)).toBeInTheDocument()
  })

  it('shows seed prompt before running', () => {
    render(<RunDemo {...defaultProps} />)
    expect(screen.getByText(/to begin seeding/i)).toBeInTheDocument()
  })

  it('shows Run Demo button initially', () => {
    render(<RunDemo {...defaultProps} />)
    expect(screen.getByRole('button', { name: /run demo/i })).toBeInTheDocument()
  })

  it('calls saveContext, submitIdea x5, and updateIdea on run', async () => {
    render(<RunDemo {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))

    await waitFor(() => expect(screen.getByText(/done — explore/i)).toBeInTheDocument(), { timeout: 5000 })

    expect(mockSaveContext).toHaveBeenCalledTimes(1)
    expect(mockSubmitIdea).toHaveBeenCalledTimes(5)
    expect(mockUpdateIdea).toHaveBeenCalledTimes(3) // 2 under_review + 1 planned
  })

  it('shows success indicators after run completes', async () => {
    render(<RunDemo {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))

    await waitFor(() => expect(screen.getByText(/done — explore/i)).toBeInTheDocument(), { timeout: 5000 })

    const successIndicators = document.querySelectorAll('[data-type="success"]')
    expect(successIndicators.length).toBeGreaterThan(0)
  })

  it('shows Done button after successful run', async () => {
    render(<RunDemo {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))

    await waitFor(() => expect(screen.getByText(/done — explore/i)).toBeInTheDocument(), { timeout: 5000 })
    expect(screen.getByRole('button', { name: /done — explore/i })).toBeInTheDocument()
  })

  it('calls onDismiss when Close is clicked', () => {
    const onDismiss = vi.fn()
    render(<RunDemo {...defaultProps} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: /close/i }))
    expect(onDismiss).toHaveBeenCalled()
  })

  it('calls onDismiss when modal dismiss button clicked', () => {
    const onDismiss = vi.fn()
    render(<RunDemo {...defaultProps} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByTestId('modal-dismiss'))
    expect(onDismiss).toHaveBeenCalled()
  })

  it('resets state on dismiss after run', async () => {
    const onDismiss = vi.fn()
    render(<RunDemo {...defaultProps} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))
    await waitFor(() => screen.getByText(/done — explore/i), { timeout: 5000 })
    fireEvent.click(screen.getByRole('button', { name: /done — explore/i }))
    expect(onDismiss).toHaveBeenCalled()
  })

  it('shows error indicator when saveContext fails', async () => {
    mockSaveContext.mockRejectedValue(new Error('DynamoDB throttled'))
    render(<RunDemo {...defaultProps} />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))

    await waitFor(() => {
      const errorIndicators = document.querySelectorAll('[data-type="error"]')
      expect(errorIndicators.length).toBeGreaterThan(0)
    }, { timeout: 5000 })
  })

  it('passes correct userId and userEmail to submitIdea', async () => {
    render(<RunDemo {...defaultProps} userId="u-42" userEmail="alice@corp.com" />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))

    await waitFor(() => expect(mockSubmitIdea).toHaveBeenCalled(), { timeout: 5000 })
    expect(mockSubmitIdea).toHaveBeenCalledWith(expect.objectContaining({
      submitterId: 'u-42',
      submitterEmail: 'alice@corp.com',
      submitterName: 'alice',
    }))
  })

  it('passes correct createdBy to saveContext', async () => {
    render(<RunDemo {...defaultProps} userId="u-99" />)
    fireEvent.click(screen.getByRole('button', { name: /run demo/i }))

    await waitFor(() => expect(mockSaveContext).toHaveBeenCalled(), { timeout: 5000 })
    expect(mockSaveContext).toHaveBeenCalledWith(expect.objectContaining({ createdBy: 'u-99' }))
  })
})
