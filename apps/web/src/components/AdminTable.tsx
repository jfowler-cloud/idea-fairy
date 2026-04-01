import { useEffect, useState } from 'react'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Table from '@cloudscape-design/components/table'
import Badge from '@cloudscape-design/components/badge'
import Select from '@cloudscape-design/components/select'
import TextFilter from '@cloudscape-design/components/text-filter'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Box from '@cloudscape-design/components/box'
import ProgressBar from '@cloudscape-design/components/progress-bar'
import { useCollection } from '@cloudscape-design/collection-hooks'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { getIdeasByStatus, updateIdea } from '../utils/api'
import type { Idea } from '../types'

interface Props {
  role: 'admin' | 'leadership' | 'user'
  userId: string
  onSelectItem?: (item: Idea | null) => void
}

const ALL_STATUSES = ['submitted', 'under_review', 'planned', 'in_progress', 'done', 'rejected', 'archived']

export function IdeaDetail({ item }: { item: Idea }) {
  return (
    <SpaceBetween size="m">
      <div>
        <Box variant="h2">{item.title || <em style={{ color: '#888' }}>Enriching…</em>}</Box>
        <Box variant="small" color="text-body-secondary">{item.submitterName} · {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}</Box>
      </div>

      {item.description && (
        <div>
          <Box variant="small" color="text-body-secondary">DESCRIPTION</Box>
          <div style={{ lineHeight: 1.6 }}><ReactMarkdown remarkPlugins={[remarkGfm]}>{item.description}</ReactMarkdown></div>
        </div>
      )}

      <SpaceBetween size="xs" direction="horizontal">
        {item.category && <Badge color="blue">{item.category.replace(/_/g, ' ')}</Badge>}
        {item.effort && <Badge color="grey">Effort: {item.effort}</Badge>}
        {item.estimatedTimeSaved && <Badge color="green">⏱ {item.estimatedTimeSaved}</Badge>}
      </SpaceBetween>

      <div style={{ display: 'flex', gap: 16 }}>
        <div style={{ flex: 1 }}>
          <Box variant="small" color="text-body-secondary">IMPACT</Box>
          <ProgressBar value={item.impactScore ?? 0} additionalInfo={`${item.impactScore ?? 0}/100`} />
        </div>
        <div style={{ flex: 1 }}>
          <Box variant="small" color="text-body-secondary">URGENCY</Box>
          <ProgressBar value={item.urgencyScore ?? 0} additionalInfo={`${item.urgencyScore ?? 0}/100`} />
        </div>
      </div>

      {(item.affectedTeams?.length ?? 0) > 0 && (
        <div>
          <Box variant="small" color="text-body-secondary">AFFECTED TEAMS</Box>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {item.affectedTeams?.map((t: string) => <Badge key={t} color="grey">{t}</Badge>)}
          </div>
        </div>
      )}

      {(item.alignmentTags?.length ?? 0) > 0 && (
        <div>
          <Box variant="small" color="text-body-secondary">TAGS</Box>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {item.alignmentTags?.map((t: string) => <Badge key={t} color="blue">#{t}</Badge>)}
          </div>
        </div>
      )}

      {item.adminNotes && (
        <div>
          <Box variant="small" color="text-body-secondary">ADMIN NOTES</Box>
          <Box variant="p">{item.adminNotes}</Box>
        </div>
      )}

      {item.rawPainPoint && (
        <div>
          <Box variant="small" color="text-body-secondary">ORIGINAL PAIN POINT</Box>
          <Box variant="p" color="text-body-secondary"><em>{item.rawPainPoint}</em></Box>
        </div>
      )}
    </SpaceBetween>
  )
}

export default function AdminTable({ onSelectItem }: Props) {
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [loading, setLoading] = useState(true)
  const [selected, setSelected] = useState<Idea[]>([])

  useEffect(() => {
    Promise.all(['submitted', 'under_review', 'planned', 'in_progress'].map(getIdeasByStatus))
      .then(results => {
        const merged = results.flat().sort((a: Idea, b: Idea) => {
          const s = (x: Idea) => x.priorityOverride ?? x.priorityScore ?? Math.round(((x.impactScore ?? 0) + (x.urgencyScore ?? 0)) / 2)
          return s(b) - s(a)
        })
        setIdeas(merged)
      })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  const { items, collectionProps, filterProps } = useCollection(ideas, {
    filtering: { empty: <Box textAlign="center">No ideas found</Box> },
    sorting: { defaultState: { sortingColumn: { sortingField: 'priorityScore' }, isDescending: true } },
    pagination: { pageSize: 25 },
  })

  const handleStatusChange = async (ideaId: string, status: string) => {
    await updateIdea({ ideaId, status })
    setIdeas(prev => prev.map(i => i.ideaId === ideaId ? { ...i, status } : i))
  }

  return (
    <Container header={<Header variant="h1" counter={`(${ideas.length})`}>Admin Table</Header>}>
      <SpaceBetween size="m">
        <TextFilter {...filterProps} filteringPlaceholder="Filter ideas" />
        <Table
          {...collectionProps}
          loading={loading}
          loadingText="Loading ideas..."
          items={items}
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => {
            setSelected(detail.selectedItems)
            onSelectItem?.(detail.selectedItems[0] ?? null)
          }}
          columnDefinitions={[
            { id: 'rank', header: '#', cell: item => items.indexOf(item) + 1, width: 50 },
            {
              id: 'title', header: 'Title', sortingField: 'title', width: 280,
              cell: item => (
                <SpaceBetween size="xs" direction="horizontal">
                  {item.title || <em>Enriching…</em>}
                  {item.priorityOverride != null && <Badge color="blue">Override</Badge>}
                </SpaceBetween>
              ),
            },
            {
              id: 'priority', header: 'Priority', sortingField: 'priorityScore', width: 160,
              cell: item => {
                const score = item.priorityOverride ?? item.priorityScore ?? Math.round(((item.impactScore ?? 0) + (item.urgencyScore ?? 0)) / 2)
                return <ProgressBar value={score} additionalInfo={Math.round(score).toString()} />
              },
            },
            { id: 'effort', header: 'Effort', sortingField: 'effort', cell: item => item.effort || '—' },
            { id: 'category', header: 'Category', sortingField: 'category', cell: item => item.category ? item.category.replace(/_/g, ' ') : '—' },
            {
              id: 'status', header: 'Status', sortingField: 'status',
              cell: item => (
                <Select
                  selectedOption={{ value: item.status, label: item.status?.replace(/_/g, ' ') }}
                  options={ALL_STATUSES.map(s => ({ value: s, label: s.replace(/_/g, ' ') }))}
                  onChange={({ detail }) => handleStatusChange(item.ideaId!, detail.selectedOption.value!)}
                  expandToViewport
                />
              ),
            },
            { id: 'submitter', header: 'Submitter', cell: item => item.submitterName || '—' },
          ]}
        />
      </SpaceBetween>
    </Container>
  )
}
