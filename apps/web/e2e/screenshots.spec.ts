/**
 * Screenshot capture spec — generates docs/images/ for the README.
 * Run with: npx playwright test e2e/screenshots.spec.ts
 */
import { test, Page } from '@playwright/test'
import { setUser, mockAuth, mockDynamoDB, mockLambda } from './helpers'

const OUT = '/home/user/Desktop/Projects/idea-fairy/docs/images'

const now = Date.now()

const ideas = [
  { ideaId: { S: 'idea-1' }, title: { S: 'Automate credential rotation' }, status: { S: 'under_review' }, priorityScore: { N: '92' }, rawPainPoint: { S: 'Manual credential rotation is error-prone and time-consuming.' }, userId: { S: 'e2e-user-1' }, createdAt: { N: String(now - 86400000) } },
  { ideaId: { S: 'idea-2' }, title: { S: 'Ephemeral dev environments' }, status: { S: 'planned' }, priorityScore: { N: '85' }, rawPainPoint: { S: 'Shared dev environments cause conflicts between teams.' }, userId: { S: 'e2e-user-1' }, createdAt: { N: String(now - 172800000) } },
  { ideaId: { S: 'idea-3' }, title: { S: 'Unified observability dashboard' }, status: { S: 'submitted' }, priorityScore: { N: '78' }, rawPainPoint: { S: 'Logs and metrics are scattered across multiple tools.' }, userId: { S: 'e2e-user-1' }, createdAt: { N: String(now - 259200000) } },
]

const scoringRun = {
  runId: { S: 'run-001' },
  createdAt: { N: String(now - 3600000) },
  triggeredBy: { S: 'manual' },
  ideasScored: { N: '3' },
  durationMs: { N: '4200' },
  contextVersion: { N: '2' },
  topIdeas: {
    L: [
      { M: { ideaId: { S: 'idea-1' }, title: { S: 'Automate credential rotation' }, priorityScore: { N: '92' } } },
      { M: { ideaId: { S: 'idea-2' }, title: { S: 'Ephemeral dev environments' }, priorityScore: { N: '85' } } },
    ],
  },
}

async function waitForContent(page: Page) {
  await page.waitForFunction(() => !document.body.innerText.includes('Loading'), { timeout: 8000 })
  await page.waitForTimeout(400)
}

test.use({ viewport: { width: 1600, height: 900 } })

test('01 - submit idea (landing page)', async ({ page }) => {
  await setUser(page)
  await mockAuth(page)
  await mockLambda(page, { statusCode: 200, ideaId: 'idea-new' })
  await page.goto('/e2e.html')
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${OUT}/landing_page.png`, fullPage: false })
})

test('02 - my ideas', async ({ page }) => {
  await setUser(page)
  await mockAuth(page)
  await mockDynamoDB(page, { Items: ideas })
  await page.goto('/e2e.html#my-ideas')
  await page.waitForFunction(() => document.querySelector('[data-testid="side-navigation"]') !== null || document.body.innerText.includes('My Ideas'), { timeout: 5000 }).catch(() => {})
  // Navigate via nav link
  await page.locator('a[href="#my-ideas"]').click().catch(() => {})
  await waitForContent(page)
  await page.screenshot({ path: `${OUT}/my_ideas.png`, fullPage: false })
})

test('03 - admin table', async ({ page }) => {
  await setUser(page, { groups: ['admins'] })
  await mockAuth(page)
  await mockDynamoDB(page, { Items: ideas })
  await mockLambda(page, { statusCode: 200 })
  await page.goto('/e2e.html')
  await page.locator('a[href="#admin"]').click()
  await waitForContent(page)
  await page.screenshot({ path: `${OUT}/admin_table.png`, fullPage: false })
})

test('04 - scoring history', async ({ page }) => {
  await setUser(page, { groups: ['admins'] })
  await mockAuth(page)
  await mockDynamoDB(page, { Items: [scoringRun] })
  await mockLambda(page, { statusCode: 200 })
  await page.goto('/e2e.html')
  await page.locator('a[href="#scoring-history"]').click()
  await waitForContent(page)
  await page.screenshot({ path: `${OUT}/scoring_history.png`, fullPage: false })
})

test('05 - leadership portal', async ({ page }) => {
  await setUser(page, { groups: ['leadership'] })
  await mockAuth(page)
  let callCount = 0
  await page.route('**/dynamodb.*.amazonaws.com/**', async route => {
    callCount++
    if (callCount === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'application/x-amz-json-1.0',
        body: JSON.stringify({ Item: { contextId: { S: 'CONFIG' }, activeContextId: { S: 'ctx-q2' } } }),
      })
    } else {
      await route.fulfill({
        status: 200,
        contentType: 'application/x-amz-json-1.0',
        body: JSON.stringify({
          Item: {
            contextId: { S: 'ctx-q2' },
            planningWindow: { S: 'Q2–Q3 2026' },
            notes: { S: 'Focus on developer experience and platform reliability.' },
            kpis: { L: [{ S: 'Reduce deploy time by 30%' }, { S: 'Achieve 99.9% uptime' }] },
            initiatives: { L: [{ S: 'Observability overhaul' }, { S: 'Self-service infra' }] },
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
  await page.locator('a[href="#leadership"]').click()
  await waitForContent(page)
  await page.screenshot({ path: `${OUT}/leadership_portal.png`, fullPage: false })
})
