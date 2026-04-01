import { useEffect, useState } from 'react'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import Table from '@cloudscape-design/components/table'
import Badge from '@cloudscape-design/components/badge'
import Box from '@cloudscape-design/components/box'
import SpaceBetween from '@cloudscape-design/components/space-between'
import { getScoringHistory } from '../utils/api'
import type { Idea, ScoringRun } from '../types'

interface Props {
  onSelectItem?: (item: ScoringRun | null) => void
}

export function RunDetail({ item }: { item: ScoringRun }) {
  return (
    <SpaceBetween size="m">
      <div>
        <Box variant="h2">{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</Box>
        <Box variant="small" color="text-body-secondary">
          Run ID: {item.runId}
        </Box>
      </div>

      <SpaceBetween size="xs" direction="horizontal">
        <Badge color={item.triggeredBy === 'scheduled' ? 'grey' : 'blue'}>
          {item.triggeredBy?.replace(/_/g, ' ')}
        </Badge>
        {item.contextVersion && <Badge color="grey">Context v{item.contextVersion}</Badge>}
        {item.durationMs && <Badge color="grey">{(item.durationMs / 1000).toFixed(1)}s</Badge>}
      </SpaceBetween>

      <div>
        <Box variant="small" color="text-body-secondary">IDEAS SCORED</Box>
        <Box variant="p">{item.ideasScored ?? '—'}</Box>
      </div>

      {Array.isArray(item.topIdeas) && item.topIdeas.length > 0 && (
        <div>
          <Box variant="small" color="text-body-secondary">TOP IDEAS (RANKED)</Box>
          <ol style={{ margin: '8px 0 0', paddingLeft: '1.4em', lineHeight: 1.8 }}>
            {item.topIdeas.map((idea: Idea, i: number) => (
              <li key={i}>
                <strong>{idea.title || idea.ideaId}</strong>
                <span style={{ color: '#666', marginLeft: 8 }}>
                  score: {Math.round(idea.priorityScore ?? 0)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </SpaceBetween>
  )
}

export default function ScoringHistory({ onSelectItem }: Props) {
  const [runs, setRuns] = useState<ScoringRun[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedItems, setSelectedItems] = useState<ScoringRun[]>([])

  useEffect(() => {
    getScoringHistory()
      .then(setRuns)
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [])

  const handleSelect = (items: ScoringRun[]) => {
    setSelectedItems(items)
    onSelectItem?.(items[0] ?? null)
  }

  return (
    <SpaceBetween size="m">
      <Box variant="p" color="text-body-secondary">
        Each time leadership saves updated strategic context (KPIs, initiatives, priority weights), the system re-scores all ideas and logs the results here. Use this to track how idea rankings shift as priorities evolve.
      </Box>
      <Container header={<Header variant="h1">Scoring History</Header>}>
        <Table
          loading={loading}
          loadingText="Loading scoring history..."
          items={runs}
          empty={<Box textAlign="center">No scoring runs yet.</Box>}
          selectionType="single"
          selectedItems={selectedItems}
          onSelectionChange={({ detail }) => handleSelect(detail.selectedItems)}
          columnDefinitions={[
            {
              id: 'date',
              header: 'Date',
              cell: item => item.createdAt ? new Date(item.createdAt).toLocaleString() : '—',
            },
            {
              id: 'trigger',
              header: 'Triggered By',
              cell: item => (
                <Badge color={item.triggeredBy === 'scheduled' ? 'grey' : 'blue'}>
                  {item.triggeredBy?.replace(/_/g, ' ')}
                </Badge>
              ),
            },
            {
              id: 'count',
              header: 'Ideas Scored',
              cell: item => item.ideasScored ?? '—',
            },
            {
              id: 'duration',
              header: 'Duration',
              cell: item => item.durationMs ? `${(item.durationMs / 1000).toFixed(1)}s` : '—',
            },
            {
              id: 'context',
              header: 'Context Version',
              cell: item => item.contextVersion ? `v${item.contextVersion}` : '—',
            },
          ]}
        />
      </Container>
    </SpaceBetween>
  )
}
