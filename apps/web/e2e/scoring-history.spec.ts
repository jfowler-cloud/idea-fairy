import { test, expect } from '@playwright/test'
import { setUser, mockAuth, navigateTo } from './helpers'

test.describe('Scoring History', () => {
  test.beforeEach(async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await mockAuth(page)
  })

  test('shows loading then empty state', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await new Promise(r => setTimeout(r, 200))
      await route.fulfill({
        status: 200,
        body: JSON.stringify({ Items: [], Count: 0 }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Scoring History')
    await expect(page.getByText(/no scoring runs yet/i)).toBeVisible({ timeout: 5000 })
  })

  test('renders scoring runs', async ({ page }) => {
    const createdAt = new Date('2026-03-01T10:00:00Z').getTime()
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{
            runId: { S: 'run-1' },
            createdAt: { N: String(createdAt) },
            triggeredBy: { S: 'manual' },
            ideasScored: { N: '10' },
            durationMs: { N: '5000' },
            contextVersion: { N: '2' },
          }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Scoring History')
    await expect(page.getByText('manual')).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('10')).toBeVisible()
    await expect(page.getByText('5.0s')).toBeVisible()
    await expect(page.getByText('v2')).toBeVisible()
  })

  test('shows dash for missing fields', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{ runId: { S: 'run-2' }, triggeredBy: { S: 'scheduled' } }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Scoring History')
    await expect(page.getByText('scheduled')).toBeVisible({ timeout: 5000 })
    // Missing fields show dashes
    const dashes = page.getByText('—')
    await expect(dashes.first()).toBeVisible()
  })

  test('selecting a run highlights it', async ({ page }) => {
    const createdAt = new Date('2026-03-01T10:00:00Z').getTime()
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{
            runId: { S: 'run-3' },
            createdAt: { N: String(createdAt) },
            triggeredBy: { S: 'manual' },
            ideasScored: { N: '5' },
            durationMs: { N: '2000' },
            contextVersion: { N: '1' },
            topIdeas: {
              L: [
                { M: { ideaId: { S: 'idea-1' }, title: { S: 'Top idea' }, priorityScore: { N: '95' } } },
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

    // ScoringHistory uses selectionType="single" — click the radio button in the row to select it
    const row = page.getByRole('row', { name: /manual/ })
    await row.getByRole('radio').click()
    await expect(row.getByRole('radio')).toBeChecked()
  })
})
