import { useEffect, useState } from 'react'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import FormField from '@cloudscape-design/components/form-field'
import Input from '@cloudscape-design/components/input'
import Textarea from '@cloudscape-design/components/textarea'
import Button from '@cloudscape-design/components/button'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Alert from '@cloudscape-design/components/alert'
import Slider from '@cloudscape-design/components/slider'
import ColumnLayout from '@cloudscape-design/components/column-layout'
import { getActiveContext, saveContext } from '../utils/api'

interface KPI { id: string; title: string; description: string; weight: number }
interface Initiative { id: string; title: string; description: string; quarter: string; weight: number }
interface Weights extends Record<string, number> { alignment: number; impact: number; effort: number; urgency: number }

interface Props { userId: string }

const DEFAULT_WEIGHTS: Weights = { alignment: 0.40, impact: 0.30, effort: 0.20, urgency: 0.10 }

export default function LeadershipPortal({ userId }: Props) {
  const [kpis, setKpis] = useState<KPI[]>([])
  const [initiatives, setInitiatives] = useState<Initiative[]>([])
  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS)
  const [planningWindow, setPlanningWindow] = useState('')
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getActiveContext().then((ctx: any) => {
      if (!ctx) return
      setKpis(ctx.kpis ?? [])
      setInitiatives(ctx.initiatives ?? [])
      setWeights(ctx.priorityWeights ?? DEFAULT_WEIGHTS)
      setPlanningWindow(ctx.planningWindow ?? '')
      setNotes(ctx.notes ?? '')
    }).catch(console.error)
  }, [])

  const weightsTotal = Object.values(weights).reduce((a, b) => a + b, 0)
  const weightsValid = Math.abs(weightsTotal - 1.0) < 0.01

  const addKpi = () => setKpis(prev => [...prev, { id: crypto.randomUUID(), title: '', description: '', weight: 1 }])
  const addInitiative = () => setInitiatives(prev => [...prev, { id: crypto.randomUUID(), title: '', description: '', quarter: '', weight: 1 }])

  const handleSave = async () => {
    if (!weightsValid) { setError('Priority weights must sum to 1.0'); return }
    setLoading(true); setError(null); setSuccess(null)
    try {
      const result = await saveContext({ kpis, initiatives, priorityWeights: weights, planningWindow, notes, createdBy: userId })
      setSuccess(`Context v${result.version} saved. Re-ranking in progress…`)
    } catch (e: any) {
      setError(e.message || 'Save failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Container header={<Header variant="h1">Leadership Portal</Header>}>
      <SpaceBetween size="l">
        {success && <Alert type="success">{success}</Alert>}
        {error && <Alert type="error">{error}</Alert>}

        <Header variant="h2">KPIs</Header>
        {kpis.map((kpi, i) => (
          <ColumnLayout key={kpi.id} columns={3}>
            <FormField label="Title">
              <Input value={kpi.title} onChange={({ detail }) => setKpis(prev => prev.map((k, j) => j === i ? { ...k, title: detail.value } : k))} />
            </FormField>
            <FormField label="Description">
              <Input value={kpi.description} onChange={({ detail }) => setKpis(prev => prev.map((k, j) => j === i ? { ...k, description: detail.value } : k))} />
            </FormField>
            <FormField label="Weight">
              <Slider value={kpi.weight} min={1} max={10} onChange={({ detail }) => setKpis(prev => prev.map((k, j) => j === i ? { ...k, weight: detail.value } : k))} />
            </FormField>
          </ColumnLayout>
        ))}
        <Button onClick={addKpi}>Add KPI</Button>

        <Header variant="h2">Initiatives</Header>
        {initiatives.map((init, i) => (
          <ColumnLayout key={init.id} columns={3}>
            <FormField label="Title">
              <Input value={init.title} onChange={({ detail }) => setInitiatives(prev => prev.map((k, j) => j === i ? { ...k, title: detail.value } : k))} />
            </FormField>
            <FormField label="Quarter">
              <Input value={init.quarter} placeholder="Q2 2026" onChange={({ detail }) => setInitiatives(prev => prev.map((k, j) => j === i ? { ...k, quarter: detail.value } : k))} />
            </FormField>
            <FormField label="Weight">
              <Slider value={init.weight} min={1} max={10} onChange={({ detail }) => setInitiatives(prev => prev.map((k, j) => j === i ? { ...k, weight: detail.value } : k))} />
            </FormField>
          </ColumnLayout>
        ))}
        <Button onClick={addInitiative}>Add Initiative</Button>

        <Header variant="h2">Priority Weights</Header>
        <Alert type={weightsValid ? 'info' : 'error'}>
          Total: {weightsTotal.toFixed(2)} {weightsValid ? '✓' : '— must equal 1.0'}
        </Alert>
        <ColumnLayout columns={4}>
          {(['alignment', 'impact', 'effort', 'urgency'] as const).map(key => (
            <FormField key={key} label={`${key.charAt(0).toUpperCase() + key.slice(1)} (${(weights[key] * 100).toFixed(0)}%)`}>
              <Slider value={weights[key]} min={0} max={1} step={0.05}
                onChange={({ detail }) => setWeights(prev => ({ ...prev, [key]: detail.value }))} />
            </FormField>
          ))}
        </ColumnLayout>

        <FormField label="Planning Window">
          <Input value={planningWindow} placeholder="Q2 2026" onChange={({ detail }) => setPlanningWindow(detail.value)} />
        </FormField>

        <FormField label="Notes">
          <Textarea value={notes} onChange={({ detail }) => setNotes(detail.value)} rows={3} />
        </FormField>

        <Button variant="primary" onClick={handleSave} loading={loading} disabled={!weightsValid}>
          Save &amp; Re-rank
        </Button>
      </SpaceBetween>
    </Container>
  )
}
