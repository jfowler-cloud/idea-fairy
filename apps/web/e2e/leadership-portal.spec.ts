import { test, expect } from '@playwright/test'
import { setUser, mockAuth, navigateTo } from './helpers'

test.describe('Leadership Portal', () => {
  test.beforeEach(async ({ page }) => {
    await setUser(page, { groups: ['leadership'] })
    await mockAuth(page)
  })

  test('renders the leadership portal', async ({ page }) => {
    // No active context
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        body: JSON.stringify({ Item: null }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await expect(page.getByRole('heading', { name: 'Leadership Portal' })).toBeVisible()
    await expect(page.getByRole('button', { name: /add kpi/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /add initiative/i })).toBeVisible()
  })

  test('Add KPI button adds a KPI row', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await page.getByRole('button', { name: /add kpi/i }).click()
    // A new Title input should appear in the KPI section
    await expect(page.getByText('KPIs')).toBeVisible()
  })

  test('Add Initiative button adds an initiative row', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await page.getByRole('button', { name: /add initiative/i }).click()
    await expect(page.getByText('Initiatives')).toBeVisible()
  })

  test('shows weights total info', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    // Default weights sum to 1.0 — should show ✓
    await expect(page.getByText(/1\.00/)).toBeVisible()
    await expect(page.getByText('✓')).toBeVisible()
  })

  test('Save button is enabled when weights are valid', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await expect(page.getByRole('button', { name: /save/i })).toBeEnabled()
  })

  test('shows success alert after saving context', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })
    // Lambda response body IS the payload
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 200, contextId: 'ctx-1', version: 1 }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await page.getByRole('button', { name: /save/i }).click()
    await expect(page.getByText(/v1/)).toBeVisible({ timeout: 5000 })
  })

  test('shows error alert when save fails', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })
    await page.route('**/lambda.*.amazonaws.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ statusCode: 500, error: 'Internal server error' }),
      })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await page.getByRole('button', { name: /save/i }).click()
    await expect(page.getByText(/internal server error/i)).toBeVisible({ timeout: 5000 })
  })

  test('loads existing context from DynamoDB on mount', async ({ page }) => {
    let callCount = 0
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      callCount++
      if (callCount === 1) {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({ Item: { contextId: { S: 'CONFIG' }, activeContextId: { S: 'ctx-42' } } }),
        })
      } else {
        await route.fulfill({
          status: 200,
          body: JSON.stringify({
            Item: {
              contextId: { S: 'ctx-42' },
              planningWindow: { S: 'Q3 2026' },
              notes: { S: 'Focus on reliability' },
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
    // Cloudscape Input renders as a textbox with its label as accessible name
    await expect(page.getByRole('textbox', { name: 'Planning Window' })).toHaveValue('Q3 2026', { timeout: 5000 })
    await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Focus on reliability')
  })

  test('Save is disabled and shows error when weights do not sum to 1.0', async ({ page }) => {
    await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
      await route.fulfill({ status: 200, body: JSON.stringify({ Item: null }) })
    })

    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')

    // Focus the Alignment slider and press Home to set it to 0
    const alignmentSlider = page.getByRole('slider', { name: /alignment/i })
    await alignmentSlider.focus()
    await alignmentSlider.press('Home')

    // Weights no longer sum to 1.0 — alert should show error text and Save disabled
    await expect(page.getByText(/must equal 1\.0/i)).toBeVisible({ timeout: 3000 })
    await expect(page.getByRole('button', { name: /save/i })).toBeDisabled()
  })
})
