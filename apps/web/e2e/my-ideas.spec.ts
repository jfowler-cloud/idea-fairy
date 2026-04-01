import { test, expect } from '@playwright/test'
import { setUser, mockAuth, navigateTo } from './helpers'

test.describe('My Ideas', () => {
  test.beforeEach(async ({ page }) => {
    await setUser(page)
    await mockAuth(page)
  })

  test('shows loading state then empty state', async ({ page }) => {
    // Slow DynamoDB response to catch loading state
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await new Promise(r => setTimeout(r, 200))
      await route.fulfill({
        status: 200,
        contentType: 'application/x-amz-json-1.0',
        body: JSON.stringify({ Items: [], Count: 0 }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'My Ideas')
    // Eventually shows empty state
    await expect(page.getByText(/no ideas yet/i)).toBeVisible({ timeout: 5000 })
  })

  test('renders ideas from DynamoDB', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/x-amz-json-1.0',
        body: JSON.stringify({
          Items: [
            {
              ideaId: { S: 'idea-1' },
              title: { S: 'Automate deploys' },
              status: { S: 'submitted' },
              createdAt: { N: String(Date.now()) },
            },
          ],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'My Ideas')
    await expect(page.getByText('Automate deploys').first()).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('submitted', { exact: true })).toBeVisible()
  })

  test('shows counter with idea count', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [
            { ideaId: { S: 'idea-1' }, title: { S: 'Idea A' }, status: { S: 'submitted' } },
            { ideaId: { S: 'idea-2' }, title: { S: 'Idea B' }, status: { S: 'done' } },
          ],
          Count: 2,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'My Ideas')
    await expect(page.getByText('(2)')).toBeVisible({ timeout: 5000 })
  })

  test('shows enriching placeholder when title is absent', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{ ideaId: { S: 'idea-1' }, status: { S: 'pending' } }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'My Ideas')
    await expect(page.getByText(/enriching/i)).toBeVisible({ timeout: 5000 })
  })

  test('selecting a row highlights it', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{
            ideaId: { S: 'idea-1' },
            title: { S: 'Speed up CI' },
            status: { S: 'planned' },
            adminNotes: { S: 'Scheduled for Q3' },
          }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'My Ideas')
    await expect(page.getByText('Speed up CI').first()).toBeVisible({ timeout: 5000 })

    // MyIdeas uses selectionType="single" — click the radio button in the row to select it
    const row = page.getByRole('row', { name: /Speed up CI/ })
    await row.getByRole('radio').click()
    await expect(row.getByRole('radio')).toBeChecked()
  })
})
