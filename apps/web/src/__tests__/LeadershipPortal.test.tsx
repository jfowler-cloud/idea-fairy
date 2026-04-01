import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LeadershipPortal from '../components/LeadershipPortal'

vi.mock('../utils/api', () => ({
  getActiveContext: vi.fn(),
  saveContext: vi.fn(),
}))

// Mock Cloudscape Slider as a native range input so onChange fires correctly
vi.mock('@cloudscape-design/components/slider', () => ({
  default: ({ value, min, max, step, onChange }: any) => (
    <input
      type="range"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={e => onChange({ detail: { value: Number(e.target.value) } })}
    />
  ),
}))

import { getActiveContext, saveContext } from '../utils/api'
const mockGetActiveContext = vi.mocked(getActiveContext)
const mockSaveContext = vi.mocked(saveContext)

beforeEach(() => vi.clearAllMocks())

describe('LeadershipPortal', () => {
  it('renders with empty state when no context loaded', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      expect(screen.getByText('Leadership Portal')).toBeInTheDocument()
    })
    expect(screen.getByText('Add KPI')).toBeInTheDocument()
    expect(screen.getByText('Add Initiative')).toBeInTheDocument()
  })

  it('loads existing context on mount', async () => {
    mockGetActiveContext.mockResolvedValue({
      kpis: [{ id: 'k1', title: 'Revenue', description: 'Grow revenue', weight: 8 }],
      initiatives: [{ id: 'i1', title: 'Platform', description: 'Rebuild', quarter: 'Q2 2026', weight: 5 }],
      priorityWeights: { alignment: 0.40, impact: 0.30, effort: 0.20, urgency: 0.10 },
      planningWindow: 'Q2 2026',
      notes: 'Focus on growth',
    })
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /planning window/i })).toHaveValue('Q2 2026')
      expect(screen.getByRole('textbox', { name: /notes/i })).toHaveValue('Focus on growth')
    })
    const textboxes = screen.getAllByRole('textbox')
    const values = textboxes.map(el => (el as HTMLInputElement).value)
    expect(values).toContain('Revenue')
    expect(values).toContain('Platform')
  })

  it('loads partial context using ?? fallbacks', async () => {
    // ctx exists but missing optional fields — exercises the ?? [] and ?? '' branches
    mockGetActiveContext.mockResolvedValue({ kpis: undefined, initiatives: undefined, priorityWeights: undefined, planningWindow: undefined, notes: undefined })
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      expect(screen.getByText('Leadership Portal')).toBeInTheDocument()
    })
    // No KPI or initiative rows rendered (fell back to [])
    expect(screen.queryAllByRole('slider').length).toBe(4) // only priority weight sliders
  })

  it('handles null context gracefully (no state change)', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      expect(screen.getByText('Leadership Portal')).toBeInTheDocument()
    })
    // No KPI rows rendered
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument()
  })

  it('handles getActiveContext throwing gracefully', async () => {
    mockGetActiveContext.mockRejectedValue(new Error('Network error'))
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      expect(screen.getByText('Leadership Portal')).toBeInTheDocument()
    })
    // No crash, no error alert shown
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Add KPI button adds a KPI row', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add KPI'))

    await userEvent.click(screen.getByText('Add KPI'))
    // A new FormField with label "Title" should appear
    expect(screen.getAllByText('Title').length).toBeGreaterThan(0)
  })

  it('Add Initiative button adds an initiative row', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add Initiative'))

    await userEvent.click(screen.getByText('Add Initiative'))
    expect(screen.getAllByText('Quarter').length).toBeGreaterThan(0)
  })

  it('KPI title input updates state', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add KPI'))

    await userEvent.click(screen.getByText('Add KPI'))
    const inputs = screen.getAllByRole('textbox')
    // First input in the KPI row is the title
    await userEvent.type(inputs[0], 'My KPI')
    expect(inputs[0]).toHaveValue('My KPI')
  })

  it('Initiative title input updates state', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add Initiative'))

    await userEvent.click(screen.getByText('Add Initiative'))
    const inputs = screen.getAllByRole('textbox')
    await userEvent.type(inputs[0], 'My Initiative')
    expect(inputs[0]).toHaveValue('My Initiative')
  })

  it('shows info alert with ✓ when weights sum to 1.0', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      // Default weights sum to 1.0
      expect(screen.getByText(/✓/)).toBeInTheDocument()
    })
  })

  it('Save button is enabled when weights are valid', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => {
      const btn = screen.getByRole('button', { name: /save/i })
      expect(btn).not.toBeDisabled()
    })
  })

  it('handleSave calls saveContext with correct payload', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    mockSaveContext.mockResolvedValue({ contextId: 'ctx-1', version: 1 })
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByRole('button', { name: /save/i }))

    await userEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => {
      expect(mockSaveContext).toHaveBeenCalledWith(expect.objectContaining({
        createdBy: 'leader-1',
        kpis: [],
        initiatives: [],
      }))
    })
  })

  it('shows success alert with version number after save', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    mockSaveContext.mockResolvedValue({ contextId: 'ctx-1', version: 3 })
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByRole('button', { name: /save/i }))

    await userEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => {
      expect(screen.getByText(/v3/)).toBeInTheDocument()
    })
  })

  it('shows error alert on save failure', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    mockSaveContext.mockRejectedValue(new Error('Save failed'))
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByRole('button', { name: /save/i }))

    await userEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => {
      expect(screen.getByText('Save failed')).toBeInTheDocument()
    })
  })

  it('shows fallback error when save error has no message', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    mockSaveContext.mockRejectedValue({})
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByRole('button', { name: /save/i }))

    await userEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => {
      expect(screen.getByText('Save failed')).toBeInTheDocument()
    })
  })

  it('planning window input updates state', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByPlaceholderText('Q2 2026'))

    // There are two Q2 2026 placeholders (planning window + initiative quarter)
    const inputs = screen.getAllByPlaceholderText('Q2 2026')
    await userEvent.type(inputs[0], 'Q3 2026')
    expect(inputs[0]).toHaveValue('Q3 2026')
  })

  it('notes textarea updates state', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Notes'))

    const textarea = screen.getByRole('textbox', { name: /notes/i })
    await userEvent.type(textarea, 'Focus on Q2')
    expect(textarea).toHaveValue('Focus on Q2')
  })

  it('KPI description input updates state (false branch of map covered by second KPI)', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add KPI'))

    await userEvent.click(screen.getByText('Add KPI'))
    await userEvent.click(screen.getByText('Add KPI'))
    const inputs = screen.getAllByRole('textbox')
    // inputs[0]=KPI1 Title, inputs[1]=KPI1 Description, inputs[2]=KPI2 Title, inputs[3]=KPI2 Description
    await userEvent.type(inputs[1], 'Grow revenue 20%')
    expect(inputs[1]).toHaveValue('Grow revenue 20%')
    expect(inputs[3]).toHaveValue('')
  })

  it('KPI weight slider updates state (false branch of map covered by second KPI)', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    const { fireEvent } = await import('@testing-library/react')
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add KPI'))

    await userEvent.click(screen.getByText('Add KPI'))
    await userEvent.click(screen.getByText('Add KPI'))
    const sliders = screen.getAllByRole('slider')
    fireEvent.change(sliders[0], { target: { value: '7' } })
    expect(sliders[0]).toHaveValue('7')
    expect(sliders[1]).toHaveValue('1')
  })

  it('Initiative quarter input updates state (false branch of map covered by second initiative)', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add Initiative'))

    await userEvent.click(screen.getByText('Add Initiative'))
    await userEvent.click(screen.getByText('Add Initiative'))
    const quarterInputs = screen.getAllByPlaceholderText('Q2 2026')
    await userEvent.type(quarterInputs[0], 'Q3 2026')
    expect(quarterInputs[0]).toHaveValue('Q3 2026')
    expect(quarterInputs[1]).toHaveValue('')
  })

  it('Initiative weight slider updates state (false branch of map covered by second initiative)', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    const { fireEvent } = await import('@testing-library/react')
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Add Initiative'))

    await userEvent.click(screen.getByText('Add Initiative'))
    await userEvent.click(screen.getByText('Add Initiative'))
    const sliders = screen.getAllByRole('slider')
    fireEvent.change(sliders[0], { target: { value: '3' } })
    expect(sliders[0]).toHaveValue('3')
    expect(sliders[1]).toHaveValue('1')
  })

  it('shows error when Save clicked with weights not summing to 1.0', async () => {
    mockGetActiveContext.mockResolvedValue(null)
    render(<LeadershipPortal userId="leader-1" />)
    await waitFor(() => screen.getByText('Leadership Portal'))

    // Change a weight slider so total != 1.0
    // The priority weight sliders render as range inputs
    const sliders = screen.getAllByRole('slider')
    // Fire a change on the first weight slider to make weights invalid
    // Set alignment to 0 (default 0.40) — total becomes 0.60, not 1.0
    const { fireEvent } = await import('@testing-library/react')
    fireEvent.change(sliders[0], { target: { value: '0' } })

    await waitFor(() => {
      // Save button should now be disabled (weightsValid = false)
      expect(screen.getByRole('button', { name: /save/i })).toBeDisabled()
    })
  })
})
