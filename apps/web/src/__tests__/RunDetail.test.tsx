import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { RunDetail } from '../components/ScoringHistory'

describe('RunDetail', () => {
  const baseItem = {
    runId: 'run-1',
    createdAt: new Date('2026-03-01T10:00:00Z').getTime(),
    triggeredBy: 'manual',
    ideasScored: 5,
    durationMs: 3000,
    contextVersion: 2,
    topIdeas: [],
  }

  it('renders run id and date', () => {
    render(<RunDetail item={baseItem} />)
    expect(screen.getByText(/run-1/i)).toBeInTheDocument()
  })

  it('renders scheduled badge in grey', () => {
    render(<RunDetail item={{ ...baseItem, triggeredBy: 'scheduled' }} />)
    expect(screen.getByText('scheduled')).toBeInTheDocument()
  })

  it('renders manual badge in blue', () => {
    render(<RunDetail item={{ ...baseItem, triggeredBy: 'manual' }} />)
    expect(screen.getByText('manual')).toBeInTheDocument()
  })

  it('renders context version badge', () => {
    render(<RunDetail item={baseItem} />)
    expect(screen.getByText('Context v2')).toBeInTheDocument()
  })

  it('renders duration badge', () => {
    render(<RunDetail item={baseItem} />)
    expect(screen.getByText('3.0s')).toBeInTheDocument()
  })

  it('does not render context badge when contextVersion missing', () => {
    render(<RunDetail item={{ ...baseItem, contextVersion: undefined }} />)
    expect(screen.queryByText(/Context v/)).not.toBeInTheDocument()
  })

  it('does not render duration badge when durationMs missing', () => {
    render(<RunDetail item={{ ...baseItem, durationMs: undefined }} />)
    expect(screen.queryByText(/\.0s/)).not.toBeInTheDocument()
  })

  it('renders ideas scored count', () => {
    render(<RunDetail item={baseItem} />)
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('renders dash when ideasScored is null', () => {
    render(<RunDetail item={{ ...baseItem, ideasScored: undefined }} />)
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('renders top ideas list when present', () => {
    const item = {
      ...baseItem,
      topIdeas: [
        { ideaId: 'i1', title: 'Great Idea', priorityScore: 90 },
        { ideaId: 'i2', title: 'Another Idea', priorityScore: 75 },
      ],
    }
    render(<RunDetail item={item} />)
    expect(screen.getByText('Great Idea')).toBeInTheDocument()
    expect(screen.getByText('Another Idea')).toBeInTheDocument()
    expect(screen.getByText(/score: 90/)).toBeInTheDocument()
  })

  it('uses ideaId as fallback when title missing', () => {
    const item = {
      ...baseItem,
      topIdeas: [{ ideaId: 'i3', priorityScore: 60 }],
    }
    render(<RunDetail item={item} />)
    expect(screen.getByText('i3')).toBeInTheDocument()
  })

  it('does not render top ideas section when empty', () => {
    render(<RunDetail item={{ ...baseItem, topIdeas: [] }} />)
    expect(screen.queryByText(/TOP IDEAS/)).not.toBeInTheDocument()
  })
})
