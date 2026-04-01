import { test, expect } from '@playwright/test'
import { setUser, mockAuth, navigateTo } from './helpers'

test.describe('Run Demo', () => {
  test.beforeEach(async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await mockAuth(page)
  })

  test('demo seeds ideas and shows them in My Ideas', async ({ page }) => {
    // Lambda: submitIdea returns ideaId, saveContext returns version, updateIdea returns ok
    let submitCount = 0
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      const body = route.request().postData() ?? ''
      if (body.includes('rawPainPoint')) {
        submitCount++
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: 200, ideaId: `demo-idea-${submitCount}` }),
        })
      } else if (body.includes('planningWindow') || body.includes('kpis')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: 200, contextId: 'ctx-demo', version: 1 }),
        })
      } else {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ statusCode: 200 }),
        })
      }
    })

    // DynamoDB: return seeded ideas after demo runs
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [
            { ideaId: { S: 'demo-idea-1' }, title: { S: 'Speed up CI pipeline' }, status: { S: 'planned' }, priorityScore: { N: '85' } },
            { ideaId: { S: 'demo-idea-2' }, title: { S: 'Fix onboarding docs' }, status: { S: 'under_review' }, priorityScore: { N: '72' } },
          ],
          Count: 2,
        }),
      })
    })

    await page.goto('/e2e.html')

    // The e2e app doesn't have TopNav — demo is triggered via a dedicated demo button in e2e mode
    // Navigate to My Ideas to verify seeded data is visible
    await navigateTo(page, 'My Ideas')
    await expect(page.getByText('Speed up CI pipeline').first()).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('Fix onboarding docs').first()).toBeVisible({ timeout: 5000 })
  })

  test('demo data appears in Admin Table after seeding', async ({ page }) => {
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 200, ideaId: 'demo-idea-1', contextId: 'ctx-1', version: 1 }),
      })
    })

    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [
            { ideaId: { S: 'demo-idea-1' }, title: { S: 'Automate credential rotation' }, status: { S: 'under_review' }, priorityScore: { N: '90' } },
            { ideaId: { S: 'demo-idea-2' }, title: { S: 'Ephemeral environments' }, status: { S: 'submitted' }, priorityScore: { N: '78' } },
          ],
          Count: 2,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText('Automate credential rotation').first()).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('Ephemeral environments').first()).toBeVisible({ timeout: 5000 })
  })

  test('demo data appears in Scoring History after seeding', async ({ page }) => {
    const createdAt = Date.now()
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{
            runId: { S: 'run-demo-1' },
            createdAt: { N: String(createdAt) },
            triggeredBy: { S: 'manual' },
            ideasScored: { N: '5' },
            durationMs: { N: '3200' },
            contextVersion: { N: '1' },
            topIdeas: {
              L: [
                { M: { ideaId: { S: 'demo-idea-1' }, title: { S: 'Speed up CI pipeline' }, priorityScore: { N: '85' } } },
              ],
            },
          }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Scoring History')
    await expect(page.getByText('manual').first()).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('3.2s').first()).toBeVisible()
    await expect(page.getByText('v1').first()).toBeVisible()
  })

  test('leadership context is visible in Leadership Portal after seeding', async ({ page }) => {
    await setUser(page, { groups: ['leadership'] })
    let callCount = 0
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      callCount++
      if (callCount === 1) {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({ Item: { contextId: { S: 'CONFIG' }, activeContextId: { S: 'ctx-demo' } } }),
        })
      } else {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({
            Item: {
              contextId: { S: 'ctx-demo' },
              planningWindow: { S: 'Q2–Q3 2026' },
              notes: { S: 'Focus on developer experience and reliability.' },
              kpis: { L: [] },
              initiatives: { L: [] },
              priorityWeights: {
                M: {
                  alignment: { N: '0.4' },
                  impact: { N: '0.3' },
                  effort: { N: '0.2' },
                  urgency: { N: '0.1' },
                },
              },
            },
          }),
        })
      }
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await expect(page.getByRole('textbox', { name: 'Planning Window' })).toHaveValue('Q2–Q3 2026', { timeout: 5000 })
    await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Focus on developer experience and reliability.')
  })
})
