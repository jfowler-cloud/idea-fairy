/**
 * E2E stub for @aws-sdk/client-bedrock-runtime.
 * Returns a fake streaming response with a JSON idea preview so SubmitIdea
 * can render the Structured Preview panel without a real Bedrock call.
 * Aliased in vite.config.ts when mode === 'e2e'.
 */

const DEFAULT_PREVIEW = JSON.stringify({
  title: 'Automate the pain point',
  description: 'This idea addresses the described pain point.',
  category: 'developer_experience',
  effort: 'medium',
  impactScore: 75,
  urgencyScore: 65,
  affectedTeams: ['platform'],
  timeSaved: '30 min/week',
  tags: ['automation'],
})

// Minimal async iterable that yields one content_block_delta chunk
async function* fakeStream() {
  const payload = `Here is a structured idea for you:\n${DEFAULT_PREVIEW}`
  const bytes = new TextEncoder().encode(
    JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: payload } })
  )
  yield { chunk: { bytes } }
}

export class BedrockRuntimeClient {
  constructor(_config: any) {}
  async send(_cmd: any) {
    return { body: fakeStream() }
  }
}

export class InvokeModelWithResponseStreamCommand {
  constructor(public input: any) {}
}
