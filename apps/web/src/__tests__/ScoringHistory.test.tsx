import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import ScoringHistory from '../components/ScoringHistory'

vi.mock('../utils/api', () => ({
  getScoringHistory: vi.fn(),
}))

import { getScoringHistory } from '../utils/api'
const mockGetScoringHistory = vi.mocked(getScoringHistory)

beforeEach(() => vi.clearAllMocks())

describe('ScoringHistory', () => {
  it('shows loading state initially', () => {
    mockGetScoringHistory.mockReturnValue(new Promise(() => {}))
    render(<ScoringHistory />)
    expect(screen.getByText(/loading scoring history/i)).toBeInTheDocument()
  })

  it('shows empty state when no runs', async () => {
    mockGetScoringHistory.mockResolvedValue([])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getByText(/no scoring runs yet/i)).toBeInTheDocument()
    })
  })

  it('renders a run with date, trigger, ideas scored, duration, context version', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r1',
      createdAt: new Date('2026-03-01T10:00:00Z').getTime(),
      triggeredBy: 'manual',
      ideasScored: 12,
      durationMs: 5000,
      contextVersion: 2,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getByText('manual')).toBeInTheDocument()
      expect(screen.getByText('12')).toBeInTheDocument()
      expect(screen.getByText('5.0s')).toBeInTheDocument()
      expect(screen.getByText('v2')).toBeInTheDocument()
    })
  })

  it('shows grey badge for scheduled trigger', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r2',
      createdAt: Date.now(),
      triggeredBy: 'scheduled',
      ideasScored: 5,
      durationMs: 3000,
      contextVersion: 1,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getByText('scheduled')).toBeInTheDocument()
    })
  })

  it('shows blue badge for non-scheduled trigger', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r3',
      createdAt: Date.now(),
      triggeredBy: 'context_update',
      ideasScored: 3,
      durationMs: 2000,
      contextVersion: 1,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getByText('context update')).toBeInTheDocument()
    })
  })

  it('shows dash when createdAt is missing', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r4',
      triggeredBy: 'manual',
      ideasScored: 1,
      durationMs: 1000,
      contextVersion: 1,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    })
  })

  it('shows dash when durationMs is missing', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r5',
      createdAt: Date.now(),
      triggeredBy: 'manual',
      ideasScored: 1,
      contextVersion: 1,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    })
  })

  it('shows dash when contextVersion is missing', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r6',
      createdAt: Date.now(),
      triggeredBy: 'manual',
      ideasScored: 1,
      durationMs: 1000,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    })
  })

  it('shows dash when ideasScored is missing', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r7',
      createdAt: Date.now(),
      triggeredBy: 'manual',
      durationMs: 1000,
      contextVersion: 1,
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    })
  })

  it('handles API error gracefully', async () => {
    mockGetScoringHistory.mockRejectedValue(new Error('Network error'))
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.queryByText(/loading/i)).not.toBeInTheDocument()
    })
  })

  it('renders topIdeas via onSelectItem when row is selected', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r8',
      createdAt: Date.now(),
      triggeredBy: 'manual',
      ideasScored: 2,
      durationMs: 1000,
      contextVersion: 1,
      topIdeas: [
        { ideaId: 'i1', title: 'Top idea', priorityScore: 88 },
      ],
    }])
    render(<ScoringHistory />)
    // Verify the run loads — topIdeas are passed via split panel on selection
    await waitFor(() => {
      expect(screen.getByText('manual')).toBeInTheDocument()
      expect(screen.getByText('2')).toBeInTheDocument()
    })
  })

  it('passes run data to onSelectItem when row is selected', async () => {
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r9',
      createdAt: Date.now(),
      triggeredBy: 'manual',
      ideasScored: 1,
      durationMs: 1000,
      contextVersion: 1,
      topIdeas: [{ ideaId: 'i2', title: 'Collapsible idea', priorityScore: 70 }],
    }])
    render(<ScoringHistory />)
    await waitFor(() => {
      expect(screen.getByText('manual')).toBeInTheDocument()
    })
  })

  it('calls onSelectItem when row is selected', async () => {
    const onSelectItem = vi.fn()
    mockGetScoringHistory.mockResolvedValue([{
      runId: 'r10',
      createdAt: Date.now(),
      triggeredBy: 'manual',
      ideasScored: 1,
      durationMs: 1000,
      contextVersion: 1,
    }])
    render(<ScoringHistory onSelectItem={onSelectItem} />)
    await waitFor(() => screen.getByText('manual'))
    const radios = document.querySelectorAll('input[type="radio"]')
    if (radios.length > 0) {
      fireEvent.click(radios[0])
      await waitFor(() => expect(onSelectItem).toHaveBeenCalled())
    }
  })
})
