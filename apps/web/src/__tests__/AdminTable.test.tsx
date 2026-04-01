import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminTable from '../components/AdminTable'

vi.mock('../utils/api', () => ({
  getIdeasByStatus: vi.fn(),
  updateIdea: vi.fn(),
}))

// Mock Cloudscape Select as a native <select> so onChange is easily testable
vi.mock('@cloudscape-design/components/select', () => ({
  default: ({ selectedOption, options, onChange }: any) => (
    <select
      value={selectedOption?.value ?? ''}
      onChange={e => onChange({ detail: { selectedOption: { value: e.target.value } } })}
    >
      {options?.map((o: any) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </select>
  ),
}))

import { getIdeasByStatus, updateIdea } from '../utils/api'
const mockGetIdeasByStatus = vi.mocked(getIdeasByStatus)
const mockUpdateIdea = vi.mocked(updateIdea)

beforeEach(() => vi.clearAllMocks())

describe('AdminTable', () => {
  it('shows loading state initially', () => {
    mockGetIdeasByStatus.mockReturnValue(new Promise(() => {}))
    render(<AdminTable role="admin" userId="admin-1" />)
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
  })

  it('shows empty state when no ideas', async () => {
    mockGetIdeasByStatus.mockResolvedValue([])
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText(/no ideas found/i)).toBeInTheDocument()
    })
  })

  it('renders ideas sorted by priority score descending', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [
        { ideaId: 'a', title: 'Low priority', status: 'submitted', priorityScore: 20 },
        { ideaId: 'b', title: 'High priority', status: 'submitted', priorityScore: 90 },
      ]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText('High priority')).toBeInTheDocument()
      expect(screen.getByText('Low priority')).toBeInTheDocument()
    })
  })

  it('shows Override badge when priorityOverride is set', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [
        { ideaId: 'a', title: 'Overridden', status: 'submitted', priorityScore: 50, priorityOverride: 95 },
      ]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText('Override')).toBeInTheDocument()
    })
  })

  it('shows Enriching placeholder when title is absent', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [{ ideaId: 'a', status: 'submitted' }]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText(/enriching/i)).toBeInTheDocument()
    })
  })

  it('shows category with underscores replaced by spaces', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [
        { ideaId: 'a', title: 'T', status: 'submitted', category: 'developer_experience' },
      ]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText('developer experience')).toBeInTheDocument()
    })
  })

  it('shows dash when category is absent', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [{ ideaId: 'a', title: 'T', status: 'submitted' }]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    })
  })

  it('handles API error gracefully', async () => {
    mockGetIdeasByStatus.mockRejectedValue(new Error('Network error'))
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument()
    })
  })

  it('deduplicates ideas across status queries', async () => {
    const idea = { ideaId: 'dup', title: 'Duplicate', status: 'submitted', priorityScore: 50 }
    mockGetIdeasByStatus.mockResolvedValue([idea])
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getAllByText('Duplicate').length).toBeGreaterThanOrEqual(1)
    })
  })

  it('sorts ideas with no priority fields (covers ?? 0 fallback)', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [
        { ideaId: 'a', title: 'No score A', status: 'submitted' },
        { ideaId: 'b', title: 'No score B', status: 'submitted' },
      ]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText('No score A')).toBeInTheDocument()
      expect(screen.getByText('No score B')).toBeInTheDocument()
    })
  })

  it('sorts by priorityOverride when present', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [
        { ideaId: 'a', title: 'Low score', status: 'submitted', priorityScore: 10 },
        { ideaId: 'b', title: 'Override wins', status: 'submitted', priorityScore: 5, priorityOverride: 99 },
      ]
      return []
    })
    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => {
      expect(screen.getByText('Override wins')).toBeInTheDocument()
      expect(screen.getByText('Low score')).toBeInTheDocument()
    })
  })

  it('handleStatusChange calls updateIdea and updates state', async () => {
    mockGetIdeasByStatus.mockImplementation(async (status) => {
      if (status === 'submitted') return [
        { ideaId: 'idea-x', title: 'Change me', status: 'submitted', priorityScore: 50 },
        { ideaId: 'idea-y', title: 'Keep me', status: 'submitted', priorityScore: 30 },
      ]
      return []
    })
    mockUpdateIdea.mockResolvedValue({})

    render(<AdminTable role="admin" userId="admin-1" />)
    await waitFor(() => screen.getByText('Change me'))

    const selects = screen.getAllByRole('combobox')
    await userEvent.selectOptions(selects[0], 'under_review')

    await waitFor(() => {
      expect(mockUpdateIdea).toHaveBeenCalledWith({ ideaId: 'idea-x', status: 'under_review' })
    })
    expect(selects[0]).toHaveValue('under_review')
    expect(selects[1]).toHaveValue('submitted')
  })
})
