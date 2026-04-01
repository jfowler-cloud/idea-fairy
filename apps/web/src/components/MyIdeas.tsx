import { useEffect, useState, useCallback } from 'react'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Table from '@cloudscape-design/components/table'
import Badge from '@cloudscape-design/components/badge'
import Box from '@cloudscape-design/components/box'
import Button from '@cloudscape-design/components/button'
import { getMyIdeas } from '../utils/api'
import type { Idea } from '../types'

interface Props {
  userId: string
  onSelectItem?: (item: Idea | null) => void
}

const STATUS_COLOR: Record<string, 'blue' | 'green' | 'grey' | 'red' | 'severity-low'> = {
  pending: 'grey',
  submitted: 'blue',
  under_review: 'blue',
  planned: 'severity-low',
  in_progress: 'severity-low',
  done: 'green',
  rejected: 'red',
  archived: 'grey',
}

export default function MyIdeas({ userId, onSelectItem }: Props) {
  const [ideas, setIdeas] = useState<Idea[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedItems, setSelectedItems] = useState<Idea[]>([])

  const load = useCallback(() => {
    setLoading(true)
    getMyIdeas(userId)
      .then(setIdeas)
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [userId])

  useEffect(() => { load() }, [load])

  const handleSelect = (items: Idea[]) => {
    setSelectedItems(items)
    onSelectItem?.(items[0] ?? null)
  }

  return (
    <Container header={
      <Header
        variant="h1"
        counter={`(${ideas.length})`}
        actions={<Button iconName="refresh" onClick={load} loading={loading}>Refresh</Button>}
      >
        My Ideas
      </Header>
    }>
      <Table
        loading={loading}
        loadingText="Loading your ideas..."
        items={ideas}
        empty={<Box textAlign="center">No ideas yet. Submit your first one!</Box>}
        selectionType="single"
        selectedItems={selectedItems}
        onSelectionChange={({ detail }) => handleSelect(detail.selectedItems)}
        columnDefinitions={[
          {
            id: 'title',
            header: 'Title',
            cell: item => item.title || <em style={{ color: '#888' }}>Enriching…</em>,
            width: 300,
          },
          {
            id: 'status',
            header: 'Status',
            cell: item => (
              <Badge color={STATUS_COLOR[item.status ?? ''] ?? 'grey'}>
                {item.status?.replace(/_/g, ' ')}
              </Badge>
            ),
          },
          {
            id: 'priority',
            header: 'Priority Score',
            cell: item => item.priorityScore != null ? Math.round(item.priorityScore) : '—',
          },
          {
            id: 'submitted',
            header: 'Submitted',
            cell: item => item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—',
          },
        ]}
      />
    </Container>
  )
}
