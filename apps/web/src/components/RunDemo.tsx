import { useState } from 'react'
import Modal from '@cloudscape-design/components/modal'
import Box from '@cloudscape-design/components/box'
import Button from '@cloudscape-design/components/button'
import SpaceBetween from '@cloudscape-design/components/space-between'
import StatusIndicator from '@cloudscape-design/components/status-indicator'
import { submitIdea, saveContext, updateIdea } from '../utils/api'

interface Props {
  visible: boolean
  onDismiss: () => void
  userId: string
  userEmail: string
}

type StepStatus = 'pending' | 'running' | 'success' | 'error'

interface Step {
  label: string
  status: StepStatus
  detail?: string
}

const DEMO_IDEAS = [
  'Our CI pipeline takes 45 minutes end-to-end. Every PR blocks the team waiting for green. We need parallel test execution.',
  'Onboarding new engineers takes 2 weeks because documentation is scattered across 6 different wikis with no clear starting point.',
  'We manually rotate AWS credentials every 90 days across 12 services. One missed rotation caused a 3-hour outage last quarter.',
  'The weekly status report takes 3 hours to compile from Jira, GitHub, and Datadog. It should be automated.',
  'Our staging environment is shared by 4 teams and constantly has conflicting deployments. We need ephemeral per-PR environments.',
]

const DEMO_CONTEXT = {
  kpis: [
    { id: 'kpi-1', title: 'Developer Velocity', description: 'PRs merged per engineer per week', weight: 8 },
    { id: 'kpi-2', title: 'System Reliability', description: 'P99 uptime across all services', weight: 9 },
    { id: 'kpi-3', title: 'Onboarding Time', description: 'Days to first production deploy for new hires', weight: 6 },
  ],
  initiatives: [
    { id: 'init-1', title: 'Platform Engineering', description: 'Internal developer platform', quarter: 'Q2 2026', weight: 9 },
    { id: 'init-2', title: 'Reliability Programme', description: 'SLO-driven reliability improvements', quarter: 'Q3 2026', weight: 8 },
  ],
  priorityWeights: { alignment: 0.40, impact: 0.30, effort: 0.20, urgency: 0.10 },
  planningWindow: 'Q2–Q3 2026',
  notes: 'Focus on developer experience and reliability. Avoid big-bang rewrites.',
}

export default function RunDemo({ visible, onDismiss, userId, userEmail }: Props) {
  const [steps, setSteps] = useState<Step[]>([])
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(false)

  const setStep = (index: number, update: Partial<Step>) =>
    setSteps(prev => prev.map((s, i) => i === index ? { ...s, ...update } : s))

  const runDemo = async () => {
    setRunning(true)
    setDone(false)

    const initialSteps: Step[] = [
      { label: 'Seed leadership context (KPIs + initiatives + weights)', status: 'pending' },
      ...DEMO_IDEAS.map((_, i) => ({ label: `Submit idea ${i + 1} of ${DEMO_IDEAS.length}`, status: 'pending' as StepStatus })),
      { label: 'Promote top 2 ideas to under_review', status: 'pending' },
      { label: 'Plan idea #1', status: 'pending' },
    ]
    setSteps(initialSteps)

    try {
      // Step 0: seed leadership context
      setStep(0, { status: 'running' })
      await saveContext({ ...DEMO_CONTEXT, createdBy: userId })
      setStep(0, { status: 'success', detail: 'v1 saved' })

      // Steps 1–5: submit ideas
      const ideaIds: string[] = []
      for (let i = 0; i < DEMO_IDEAS.length; i++) {
        const stepIdx = i + 1
        setStep(stepIdx, { status: 'running' })
        const result = await submitIdea({
          submitterId: userId,
          submitterEmail: userEmail,
          submitterName: userEmail.split('@')[0],
          rawPainPoint: DEMO_IDEAS[i],
        })
        ideaIds.push(result.ideaId)
        setStep(stepIdx, { status: 'success', detail: result.ideaId })
      }

      // Step 6: promote top 2 to under_review
      const promoteIdx = DEMO_IDEAS.length + 1
      setStep(promoteIdx, { status: 'running' })
      await Promise.all([
        updateIdea({ ideaId: ideaIds[0], status: 'under_review', adminNotes: 'High impact — fast-tracking to review.' }),
        updateIdea({ ideaId: ideaIds[1], status: 'under_review', adminNotes: 'Onboarding pain is real — reviewing now.' }),
      ])
      setStep(promoteIdx, { status: 'success', detail: `${ideaIds[0]}, ${ideaIds[1]}` })

      // Step 7: plan idea #1
      const planIdx = DEMO_IDEAS.length + 2
      setStep(planIdx, { status: 'running' })
      await updateIdea({ ideaId: ideaIds[0], status: 'planned', estimatedTimeline: 'Q2 2026' })
      setStep(planIdx, { status: 'success', detail: 'Planned for Q2 2026' })

      setDone(true)
    } catch (e: any) {
      // Mark any still-running step as error
      setSteps(prev => prev.map(s => s.status === 'running' ? { ...s, status: 'error', detail: e.message } : s))
    } finally {
      setRunning(false)
    }
  }

  const handleDismiss = () => {
    setSteps([])
    setDone(false)
    onDismiss()
  }

  return (
    <Modal
      visible={visible}
      onDismiss={handleDismiss}
      header="▶ Run Demo"
      size="medium"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={handleDismiss} disabled={running}>Close</Button>
            {!done && <Button variant="primary" onClick={runDemo} loading={running} disabled={running}>Run Demo</Button>}
            {done && <Button variant="primary" onClick={handleDismiss}>Done — explore the app!</Button>}
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="s">
        <p>
          Seeds the app with realistic demo data: a leadership context, {DEMO_IDEAS.length} ideas across
          different pain-point categories, and status transitions so every view has something to show.
        </p>
        {steps.length === 0 && !running && (
          <Box color="text-body-secondary">Click <strong>Run Demo</strong> to begin seeding.</Box>
        )}
        {steps.map((step, i) => (
          <SpaceBetween key={i} direction="horizontal" size="xs">
            <StatusIndicator type={
              step.status === 'success' ? 'success'
              : step.status === 'error' ? 'error'
              : step.status === 'running' ? 'loading'
              : 'pending'
            }>
              {step.label}{step.detail ? ` — ${step.detail}` : ''}
            </StatusIndicator>
          </SpaceBetween>
        ))}
        {done && (
          <StatusIndicator type="success">
            Demo seeded! Navigate to <strong>My Ideas</strong>, <strong>Admin Table</strong>, and <strong>Scoring History</strong> to explore.
          </StatusIndicator>
        )}
      </SpaceBetween>
    </Modal>
  )
}
