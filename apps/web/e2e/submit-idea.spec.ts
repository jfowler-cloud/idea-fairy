import { test, expect } from '@playwright/test'
import { setUser, mockAuth, mockDynamoDB } from './helpers'

// SubmitIdea is a chat-based UI:
//   - "Refine Your Idea" heading with a Textarea + "Send" button
//   - After AI responds with a JSON preview, a "✅ Submit Idea" button appears
//   - Submitting calls the Lambda submitIdea function

// Helper: stub Bedrock streaming so the AI "responds" with a valid idea JSON
async function mockBedrock(page: any, ideaJson: object) {
  await page.route('**/bedrock-runtime.*.amazonaws.com/**', async (route: any) => {
    // Bedrock streaming response: each chunk is a JSON event
    const payload = JSON.stringify(ideaJson)
    const chunk = JSON.stringify({
      type: 'content_block_delta',
      delta: { type: 'text_delta', text: payload },
    })
    const encoded = new TextEncoder().encode(chunk)
    // Minimal event-stream framing that the SDK can parse
    await route.fulfill({
      status: 200,
      contentType: 'application/vnd.amazon.eventstream',
      body: encoded,
    })
  })
}

test.describe('Submit Idea', () => {
  test.beforeEach(async ({ page }) => {
    await setUser(page)
    await mockAuth(page)
    await mockDynamoDB(page, {})
  })

  test('renders the chat interface', async ({ page }) => {
    await page.goto('/e2e.html')
    await expect(page.getByText('Refine Your Idea')).toBeVisible()
    await expect(page.getByRole('button', { name: /send/i })).toBeVisible()
  })

  test('Send button is disabled when textarea is empty', async ({ page }) => {
    await page.goto('/e2e.html')
    const btn = page.getByRole('button', { name: /send/i })
    await expect(btn).toBeDisabled()
  })

  test('Send button enables when text is entered', async ({ page }) => {
    await page.goto('/e2e.html')
    await page.getByPlaceholder(/describe your pain point/i).fill('Our deploy pipeline takes 45 minutes')
    const btn = page.getByRole('button', { name: /send/i })
    await expect(btn).toBeEnabled()
  })

  test('shows success alert after successful submission', async ({ page }) => {
    // Stub Bedrock to return a valid idea preview JSON
    const ideaPreview = {
      title: 'Speed up deploy pipeline',
      description: 'Reduce deploy time from 45 min to under 10 min.',
      category: 'developer_experience',
      effort: 'medium',
      impactScore: 80,
      urgencyScore: 70,
      affectedTeams: ['platform'],
      timeSaved: '35 min/deploy',
      tags: ['ci-cd'],
    }
    await mockBedrock(page, ideaPreview)

    // Stub Lambda submitIdea
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 200, ideaId: 'idea-e2e-001' }),
      })
    })

    await page.goto('/e2e.html')
    await page.getByPlaceholder(/describe your pain point/i).fill('Our deploy pipeline takes 45 minutes')
    await page.getByRole('button', { name: /send/i }).click()

    // Wait for the Submit Idea button to appear (after AI preview renders)
    await expect(page.getByRole('button', { name: /submit idea/i })).toBeVisible({ timeout: 10000 })
    await page.getByRole('button', { name: /submit idea/i }).click()
    await expect(page.getByText(/idea-e2e-001/)).toBeVisible({ timeout: 5000 })
  })

  test('clears chat after successful submission', async ({ page }) => {
    const ideaPreview = {
      title: 'Fix onboarding docs',
      description: 'Docs are outdated.',
      category: 'documentation',
      effort: 'low',
      impactScore: 60,
      urgencyScore: 50,
      affectedTeams: [],
      timeSaved: '1h',
      tags: [],
    }
    await mockBedrock(page, ideaPreview)
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 200, ideaId: 'idea-e2e-002' }),
      })
    })

    await page.goto('/e2e.html')
    await page.getByPlaceholder(/describe your pain point/i).fill('Some pain point')
    await page.getByRole('button', { name: /send/i }).click()
    await expect(page.getByRole('button', { name: /submit idea/i })).toBeVisible({ timeout: 10000 })
    await page.getByRole('button', { name: /submit idea/i }).click()
    await expect(page.getByText(/idea-e2e-002/)).toBeVisible({ timeout: 5000 })
    // After submission, chat is cleared — Submit Idea button disappears
    await expect(page.getByRole('button', { name: /submit idea/i })).not.toBeVisible()
  })

  test('shows error alert on submission failure', async ({ page }) => {
    const ideaPreview = {
      title: 'Some idea',
      description: 'desc',
      category: 'other',
      effort: 'low',
      impactScore: 50,
      urgencyScore: 50,
      affectedTeams: [],
      timeSaved: '',
      tags: [],
    }
    await mockBedrock(page, ideaPreview)
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 429, error: 'Rate limited' }),
      })
    })

    await page.goto('/e2e.html')
    await page.getByPlaceholder(/describe your pain point/i).fill('Some pain point')
    await page.getByRole('button', { name: /send/i }).click()
    await expect(page.getByRole('button', { name: /submit idea/i })).toBeVisible({ timeout: 10000 })
    await page.getByRole('button', { name: /submit idea/i }).click()
    await expect(page.getByText(/rate limited/i)).toBeVisible({ timeout: 5000 })
  })

  test('shows placeholder text in empty chat', async ({ page }) => {
    await page.goto('/e2e.html')
    await expect(page.getByText(/start by describing a pain point/i)).toBeVisible()
  })

  test('shows Structured Preview heading after AI responds', async ({ page }) => {
    const ideaPreview = {
      title: 'Automate config sync',
      description: 'Sync configs automatically.',
      category: 'developer_experience',
      effort: 'medium',
      impactScore: 75,
      urgencyScore: 65,
      affectedTeams: ['platform'],
      timeSaved: '20 min',
      tags: ['automation'],
    }
    await mockBedrock(page, ideaPreview)

    await page.goto('/e2e.html')
    await page.getByPlaceholder(/describe your pain point/i).fill('Config sync is manual')
    await page.getByRole('button', { name: /send/i }).click()
    await expect(page.getByText('Structured Preview')).toBeVisible({ timeout: 10000 })
  })

  test('nav shows only Submit Idea and My Ideas for regular user', async ({ page }) => {
    await page.goto('/e2e.html')
    await expect(page.getByRole('link', { name: 'Submit Idea' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'My Ideas' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Admin Table' })).not.toBeVisible()
    await expect(page.getByRole('link', { name: 'Leadership Portal' })).not.toBeVisible()
  })
})
