import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { IdeaDetail } from '../components/AdminTable'

describe('IdeaDetail', () => {
  const baseItem = {
    title: 'Test Idea',
    submitterName: 'Alice',
    createdAt: new Date('2026-01-01').getTime(),
    impactScore: 80,
    urgencyScore: 60,
  }

  it('renders title and submitter', () => {
    render(<IdeaDetail item={baseItem} />)
    expect(screen.getByText('Test Idea')).toBeInTheDocument()
    expect(screen.getByText(/Alice/)).toBeInTheDocument()
  })

  it('renders description when present', () => {
    render(<IdeaDetail item={{ ...baseItem, description: 'A great idea' }} />)
    expect(screen.getByText('A great idea')).toBeInTheDocument()
  })

  it('does not render description section when absent', () => {
    render(<IdeaDetail item={baseItem} />)
    expect(screen.queryByText('DESCRIPTION')).not.toBeInTheDocument()
  })

  it('renders category badge when present', () => {
    render(<IdeaDetail item={{ ...baseItem, category: 'cost_savings' }} />)
    expect(screen.getByText('cost savings')).toBeInTheDocument()
  })

  it('renders effort badge when present', () => {
    render(<IdeaDetail item={{ ...baseItem, effort: 'low' }} />)
    expect(screen.getByText('Effort: low')).toBeInTheDocument()
  })

  it('renders estimatedTimeSaved badge when present', () => {
    render(<IdeaDetail item={{ ...baseItem, estimatedTimeSaved: '2h/week' }} />)
    expect(screen.getByText(/2h\/week/)).toBeInTheDocument()
  })

  it('renders affected teams when present', () => {
    render(<IdeaDetail item={{ ...baseItem, affectedTeams: ['Engineering', 'Product'] }} />)
    expect(screen.getByText('Engineering')).toBeInTheDocument()
    expect(screen.getByText('Product')).toBeInTheDocument()
  })

  it('does not render affected teams section when empty', () => {
    render(<IdeaDetail item={{ ...baseItem, affectedTeams: [] }} />)
    expect(screen.queryByText('AFFECTED TEAMS')).not.toBeInTheDocument()
  })

  it('renders alignment tags when present', () => {
    render(<IdeaDetail item={{ ...baseItem, alignmentTags: ['efficiency', 'growth'] }} />)
    expect(screen.getByText('#efficiency')).toBeInTheDocument()
    expect(screen.getByText('#growth')).toBeInTheDocument()
  })

  it('does not render tags section when empty', () => {
    render(<IdeaDetail item={{ ...baseItem, alignmentTags: [] }} />)
    expect(screen.queryByText('TAGS')).not.toBeInTheDocument()
  })

  it('renders admin notes when present', () => {
    render(<IdeaDetail item={{ ...baseItem, adminNotes: 'Needs review' }} />)
    expect(screen.getByText('Needs review')).toBeInTheDocument()
  })

  it('does not render admin notes section when absent', () => {
    render(<IdeaDetail item={baseItem} />)
    expect(screen.queryByText('ADMIN NOTES')).not.toBeInTheDocument()
  })

  it('renders rawPainPoint when present', () => {
    render(<IdeaDetail item={{ ...baseItem, rawPainPoint: 'Original pain' }} />)
    expect(screen.getByText('Original pain')).toBeInTheDocument()
  })

  it('does not render rawPainPoint section when absent', () => {
    render(<IdeaDetail item={baseItem} />)
    expect(screen.queryByText('ORIGINAL PAIN POINT')).not.toBeInTheDocument()
  })

  it('renders impact and urgency progress bars', () => {
    render(<IdeaDetail item={baseItem} />)
    expect(screen.getByText('IMPACT')).toBeInTheDocument()
    expect(screen.getByText('URGENCY')).toBeInTheDocument()
  })

  it('handles missing impactScore and urgencyScore gracefully', () => {
    render(<IdeaDetail item={{ ...baseItem, impactScore: undefined, urgencyScore: undefined }} />)
    expect(screen.getAllByText('0/100').length).toBe(2)
  })
})
