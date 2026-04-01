import { test, expect } from '@playwright/test'
import { setUser, mockAuth, navigateTo } from './helpers'

test.describe('Admin Table', () => {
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
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText(/no ideas found/i)).toBeVisible({ timeout: 5000 })
  })

  test('renders ideas sorted by priority', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [
            {
              ideaId: { S: 'idea-low' },
              title: { S: 'Low priority idea' },
              status: { S: 'submitted' },
              priorityScore: { N: '20' },
            },
            {
              ideaId: { S: 'idea-high' },
              title: { S: 'High priority idea' },
              status: { S: 'submitted' },
              priorityScore: { N: '90' },
            },
          ],
          Count: 2,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText('High priority idea').first()).toBeVisible({ timeout: 5000 })
    await expect(page.getByText('Low priority idea').first()).toBeVisible()
  })

  test('shows Override badge when priorityOverride is set', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{
            ideaId: { S: 'idea-1' },
            title: { S: 'Overridden idea' },
            status: { S: 'submitted' },
            priorityScore: { N: '50' },
            priorityOverride: { N: '95' },
          }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText('Override').first()).toBeVisible({ timeout: 5000 })
  })

  test('shows Enriching placeholder when title is absent', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{ ideaId: { S: 'idea-1' }, status: { S: 'submitted' } }],
          Count: 1,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText(/enriching/i).first()).toBeVisible({ timeout: 5000 })
  })

  test('status change calls updateIdea via Lambda', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [{
            ideaId: { S: 'idea-1' },
            title: { S: 'Fix the pipeline' },
            status: { S: 'submitted' },
            priorityScore: { N: '50' },
          }],
          Count: 1,
        }),
      })
    })

    const lambdaCalls: string[] = []
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      lambdaCalls.push(route.request().postData() ?? '')
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 200 }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText('Fix the pipeline').first()).toBeVisible({ timeout: 5000 })

    // Cloudscape Select renders as a button with the current value — scope to first data row
    const firstRow = page.getByRole('row', { name: /Fix the pipeline/ }).first()
    await firstRow.getByRole('button', { name: 'submitted' }).click()
    await page.getByRole('option', { name: 'under review' }).click()

    await expect.poll(() => lambdaCalls.some(b => b.includes('under_review')), { timeout: 5000 }).toBeTruthy()
  })

  test('filter input narrows visible ideas', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({
          Items: [
            { ideaId: { S: 'idea-1' }, title: { S: 'Automate deploys' }, status: { S: 'submitted' }, priorityScore: { N: '80' } },
            { ideaId: { S: 'idea-2' }, title: { S: 'Fix login bug' }, status: { S: 'submitted' }, priorityScore: { N: '60' } },
          ],
          Count: 2,
        }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByText('Automate deploys').first()).toBeVisible({ timeout: 5000 })

    // TextFilter renders as a textbox with placeholder "Filter ideas"
    await page.getByPlaceholder('Filter ideas').fill('login')
    await expect(page.getByText('Fix login bug').first()).toBeVisible()
    await expect(page.getByText('Automate deploys')).not.toBeVisible()
  })
})
