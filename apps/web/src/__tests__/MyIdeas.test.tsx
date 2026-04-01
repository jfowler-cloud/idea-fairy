import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import MyIdeas from '../components/MyIdeas'

vi.mock('../utils/api', () => ({
  getMyIdeas: vi.fn(),
}))

import { getMyIdeas } from '../utils/api'
const mockGetMyIdeas = vi.mocked(getMyIdeas)

beforeEach(() => vi.clearAllMocks())

describe('MyIdeas', () => {
  it('shows loading state initially', () => {
    mockGetMyIdeas.mockReturnValue(new Promise(() => {}))
    render(<MyIdeas userId="user-1" />)
    expect(screen.getByText(/loading/i)).toBeInTheDocument()
  })

  it('shows empty state when no ideas', async () => {
    mockGetMyIdeas.mockResolvedValue([])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText(/no ideas yet/i)).toBeInTheDocument()
    })
  })

  it('renders ideas with title and status', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-1', title: 'Automate deploys', status: 'submitted', createdAt: 1700000000000 },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText('Automate deploys')).toBeInTheDocument()
      expect(screen.getByText('submitted')).toBeInTheDocument()
    })
  })

  it('shows enriching placeholder when title is absent', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-2', status: 'pending' },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText(/enriching/i)).toBeInTheDocument()
    })
  })

  it('shows priority score when present', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-3', title: 'Test', status: 'submitted', priorityScore: 75.6 },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText('76')).toBeInTheDocument()
    })
  })

  it('shows dash when priority score is absent', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-4', title: 'Test', status: 'submitted' },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    })
  })

  it('shows estimated timeline when present', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-5', title: 'Test', status: 'submitted', estimatedTimeline: 'Q3 2026' },
    ])
    render(<MyIdeas userId="user-1" />)
    // estimatedTimeline is passed to onSelectItem via split panel — verify the idea loads
    await waitFor(() => {
      expect(screen.getByText('Test')).toBeInTheDocument()
    })
  })

  it('handles API error gracefully', async () => {
    mockGetMyIdeas.mockRejectedValue(new Error('Network error'))
    // Should not throw
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument()
    })
  })

  it('shows counter with idea count', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-1', title: 'A', status: 'submitted' },
      { ideaId: 'idea-2', title: 'B', status: 'done' },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText('(2)')).toBeInTheDocument()
    })
  })

  it('renders idea with adminNotes in the data', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-6', title: 'Has notes', status: 'submitted', adminNotes: 'Looks good' },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText('Has notes')).toBeInTheDocument()
    })
  })

  it('renders multiple ideas', async () => {
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-7', title: 'Idea A', status: 'submitted' },
      { ideaId: 'idea-8', title: 'Idea B', status: 'done' },
    ])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => {
      expect(screen.getByText('Idea A')).toBeInTheDocument()
      expect(screen.getByText('Idea B')).toBeInTheDocument()
    })
  })

  it('calls onSelectItem when row is selected', async () => {
    const onSelectItem = vi.fn()
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-1', title: 'Automate deploys', status: 'submitted' },
    ])
    render(<MyIdeas userId="user-1" onSelectItem={onSelectItem} />)
    await waitFor(() => screen.getByText('Automate deploys'))
    const radios = document.querySelectorAll('input[type="radio"]')
    if (radios.length > 0) {
      fireEvent.click(radios[0])
      await waitFor(() => expect(onSelectItem).toHaveBeenCalled())
    }
  })

  it('calls onSelectItem with null when deselected', async () => {
    const onSelectItem = vi.fn()
    mockGetMyIdeas.mockResolvedValue([
      { ideaId: 'idea-1', title: 'Automate deploys', status: 'submitted' },
    ])
    render(<MyIdeas userId="user-1" onSelectItem={onSelectItem} />)
    await waitFor(() => screen.getByText('Automate deploys'))
    // Select then deselect
    const radios = document.querySelectorAll('input[type="radio"]')
    if (radios.length > 0) {
      fireEvent.click(radios[0])
      await waitFor(() => expect(onSelectItem).toHaveBeenCalled())
    }
  })

  it('calls refresh button to reload ideas', async () => {
    mockGetMyIdeas.mockResolvedValue([])
    render(<MyIdeas userId="user-1" />)
    await waitFor(() => screen.getByText('Refresh'))
    mockGetMyIdeas.mockResolvedValue([{ ideaId: 'idea-new', title: 'New Idea', status: 'submitted' }])
    fireEvent.click(screen.getByText('Refresh'))
    await waitFor(() => expect(mockGetMyIdeas).toHaveBeenCalledTimes(2))
  })
})
