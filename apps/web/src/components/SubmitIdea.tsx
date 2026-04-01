import { useState, useRef, useEffect } from 'react'
import Grid from '@cloudscape-design/components/grid'
import Container from '@cloudscape-design/components/container'
import Header from '@cloudscape-design/components/header'
import SpaceBetween from '@cloudscape-design/components/space-between'
import Textarea from '@cloudscape-design/components/textarea'
import Button from '@cloudscape-design/components/button'
import Alert from '@cloudscape-design/components/alert'
import Badge from '@cloudscape-design/components/badge'
import Box from '@cloudscape-design/components/box'
import Spinner from '@cloudscape-design/components/spinner'
import { BedrockRuntimeClient, InvokeModelWithResponseStreamCommand } from '@aws-sdk/client-bedrock-runtime'
import { fetchAuthSession } from 'aws-amplify/auth'
import { awsConfig } from '../config/amplify'
import { submitIdea } from '../utils/api'

interface Props {
  userId: string
  userEmail: string
  userName: string
}

interface Message {
  role: 'user' | 'assistant'
  content: string
}

interface IdeaPreview {
  title: string
  description: string
  category: string
  effort: string
  impactScore: number
  urgencyScore: number
  affectedTeams: string[]
  timeSaved: string
  tags: string[]
}

const MODEL_ID = 'us.anthropic.claude-haiku-4-5-20251001-v1:0'

const SYSTEM_PROMPT = `You are an idea refinement assistant for a tooling team's idea management system.
Your job is to help users articulate their pain points into structured, actionable ideas through conversation.

After each user message, respond conversationally AND output a JSON block with the current best structured idea.
Always end your response with a JSON block in this exact format (no markdown fences, just raw JSON on its own line starting with {"title":):

{"title":"...","description":"...","category":"developer_experience|infrastructure|tooling|process|security","effort":"small|medium|large|xl","impactScore":0-100,"urgencyScore":0-100,"affectedTeams":["..."],"timeSaved":"...","tags":["..."]}

Keep the conversation natural and helpful. Ask clarifying questions if needed. Update the JSON as the idea evolves.`

function isIdeaPreview(obj: unknown): obj is IdeaPreview {
  return typeof obj === 'object' && obj !== null && ('title' in obj || 'category' in obj)
}

function parseLast(text: string): IdeaPreview | null {
  const lines = text.split('\n').reverse()
  for (const line of lines) {
    const t = line.trim()
    if (t.startsWith('{')) {
      try {
        const parsed = JSON.parse(t)
        if (isIdeaPreview(parsed)) return parsed
      } catch { /* continue */ }
    }
  }
  return null
}

function isJsonLine(line: string): boolean {
  const t = line.trim()
  if (!t.startsWith('{')) return false
  try {
    return isIdeaPreview(JSON.parse(t))
  } catch {
    return false
  }
}

function stripJson(text: string): string {
  return text.split('\n').filter(l => !isJsonLine(l)).join('\n').trim()
}

const EFFORT_COLOR: Record<string, 'blue' | 'green' | 'red' | 'severity-medium'> = {
  small: 'green', medium: 'blue', large: 'severity-medium', xl: 'red',
}

const CATEGORY_LABEL: Record<string, string> = {
  developer_experience: 'Dev Experience', infrastructure: 'Infrastructure',
  tooling: 'Tooling', process: 'Process', security: 'Security',
}

function ScoreBar({ label, value }: { label: string; value: number }) {
  const color = value >= 70 ? '#2ea597' : value >= 40 ? '#f89256' : '#d91515'
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
        <Box variant="small" color="text-body-secondary">{label}</Box>
        <Box variant="small" fontWeight="bold">{value}/100</Box>
      </div>
      <div style={{ background: 'var(--color-background-input-disabled, #414d5c)', borderRadius: 4, height: 8 }}>
        <div style={{ width: `${value}%`, background: color, borderRadius: 4, height: 8, transition: 'width 0.4s ease' }} />
      </div>
    </div>
  )
}

function IdeaCard({ preview, streaming }: { preview: IdeaPreview; streaming: boolean }) {
  return (
    <SpaceBetween size="m">
      <div>
        <Box variant="small" color="text-body-secondary">TITLE</Box>
        <Box variant="h3">{preview.title}{streaming && <Spinner size="normal" />}</Box>
      </div>

      <div>
        <Box variant="small" color="text-body-secondary">DESCRIPTION</Box>
        <Box variant="p">{preview.description}</Box>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Badge color="blue">{CATEGORY_LABEL[preview.category] ?? preview.category}</Badge>
        <Badge color={EFFORT_COLOR[preview.effort] ?? 'grey'}>Effort: {preview.effort}</Badge>
        {preview.timeSaved && <Badge color="green">⏱ {preview.timeSaved}</Badge>}
      </div>

      <SpaceBetween size="xs">
        <ScoreBar label="Impact" value={preview.impactScore} />
        <ScoreBar label="Urgency" value={preview.urgencyScore} />
      </SpaceBetween>

      {preview.affectedTeams?.length > 0 && (
        <div>
          <Box variant="small" color="text-body-secondary">AFFECTED TEAMS</Box>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {preview.affectedTeams.map(t => <Badge key={t} color="grey">{t}</Badge>)}
          </div>
        </div>
      )}

      {preview.tags?.length > 0 && (
        <div>
          <Box variant="small" color="text-body-secondary">TAGS</Box>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            {preview.tags.map(t => <Badge key={t} color="blue">#{t}</Badge>)}
          </div>
        </div>
      )}
    </SpaceBetween>
  )
}

export default function SubmitIdea({ userId, userEmail, userName }: Props) {
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [preview, setPreview] = useState<IdeaPreview | null>(null)
  const [streaming, setStreaming] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, streaming])

  async function sendMessage() {
    const text = input.trim()
    if (!text || streaming) return
    setInput('')
    setError(null)

    const newMessages: Message[] = [...messages, { role: 'user', content: text }]
    setMessages(newMessages)
    setStreaming(true)

    try {
      const session = await fetchAuthSession()
      const client = new BedrockRuntimeClient({ region: awsConfig.region, credentials: session.credentials })

      const body = JSON.stringify({
        anthropic_version: 'bedrock-2023-05-31',
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: newMessages.map(m => ({ role: m.role, content: m.content })),
      })

      const cmd = new InvokeModelWithResponseStreamCommand({ modelId: MODEL_ID, body, contentType: 'application/json', accept: 'application/json' })
      const response = await client.send(cmd)

      let full = ''
      const assistantMsg: Message = { role: 'assistant', content: '' }
      setMessages(prev => [...prev, assistantMsg])

      for await (const chunk of response.body!) {
        if (chunk.chunk?.bytes) {
          const decoded = JSON.parse(new TextDecoder().decode(chunk.chunk.bytes))
          if (decoded.type === 'content_block_delta' && decoded.delta?.text) {
            full += decoded.delta.text
            const parsed = parseLast(full)
            if (parsed) setPreview(parsed)
            setMessages(prev => {
              const updated = [...prev]
              updated[updated.length - 1] = { role: 'assistant', content: full }
              return updated
            })
          }
        }
      }
    } catch (e: any) {
      setError(e.message || 'Failed to get AI response')
    } finally {
      setStreaming(false)
    }
  }

  async function handleSubmit() {
    if (!preview) return
    setSubmitting(true)
    setError(null)
    try {
      // Use only user messages as the raw pain point (structured data is passed separately)
      const userMessages = messages.filter(m => m.role === 'user').map(m => m.content)
      const rawPainPoint = userMessages.join('\n\n').slice(0, 2000)

      const result = await submitIdea({
        submitterId: userId,
        submitterEmail: userEmail,
        submitterName: userName,
        rawPainPoint,
        // Pass refined preview so enrichment agent has full context
        refinedTitle: preview.title,
        refinedDescription: preview.description,
        category: preview.category,
        effort: preview.effort,
        impactScore: preview.impactScore,
        urgencyScore: preview.urgencyScore,
        affectedTeams: preview.affectedTeams,
        estimatedTimeSaved: preview.timeSaved,
        alignmentTags: preview.tags,
      })
      setSuccess(`Idea submitted (ID: ${result.ideaId}). AI is enriching it — check "My Ideas" shortly.`)
      setMessages([])
      setPreview(null)
    } catch (e: any) {
      setError(e.message || 'Submission failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div style={{ marginTop: 0 }}>
    <SpaceBetween size="m">
      {success && <Alert type="success" dismissible onDismiss={() => setSuccess(null)}>{success}</Alert>}
      {error && <Alert type="error" dismissible onDismiss={() => setError(null)}>{error}</Alert>}

      <Grid gridDefinition={[{ colspan: 5 }, { colspan: 7 }]}>
        {/* Chat panel */}
        <Container header={<Header variant="h2" description="Describe your pain point — the AI will help structure it into an idea.">Refine Your Idea</Header>}>
          <SpaceBetween size="m">
            <div style={{ minHeight: 320, maxHeight: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
              {messages.length === 0 && (
                <Box color="text-body-secondary" variant="p">
                  Start by describing a pain point. For example: <em>"Every deploy requires manually updating config files across 3 repos..."</em>
                </Box>
              )}
              {messages.map((m, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: m.role === 'user' ? 'flex-end' : 'flex-start' }}>
                  <div style={{
                    maxWidth: '85%', padding: '10px 14px', borderRadius: 12,
                    background: m.role === 'user' ? 'var(--color-background-button-primary-default, #0972d3)' : 'var(--color-background-container-content, #1a2332)',
                    color: m.role === 'user' ? '#fff' : 'inherit',
                    whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.5,
                  }}>
                    {m.role === 'assistant' ? stripJson(m.content) : m.content}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <Textarea
              value={input}
              onChange={({ detail }) => setInput(detail.value)}
              onKeyDown={(e: any) => { if (e.detail.key === 'Enter' && !e.detail.shiftKey) { e.preventDefault(); sendMessage() } }}
              placeholder="Describe your pain point... (Enter to send, Shift+Enter for new line)"
              rows={3}
              disabled={streaming || submitting}
            />

            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="primary" onClick={sendMessage} loading={streaming} disabled={!input.trim() || submitting}>
                Send
              </Button>
              {preview && (
                <Button variant="normal" onClick={handleSubmit} loading={submitting} disabled={streaming}>
                  ✅ Submit Idea
                </Button>
              )}
            </div>
          </SpaceBetween>
        </Container>

        {/* Preview panel */}
        <div>
          {preview && (
            <Container header={<Header variant="h2" description="Live preview — updates as you refine.">Structured Preview</Header>}>
              <IdeaCard preview={preview} streaming={streaming} />
            </Container>
          )}
        </div>
      </Grid>
    </SpaceBetween>
    </div>
  )
}
