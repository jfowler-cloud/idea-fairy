import { test, expect } from '@playwright/test'
import { setUser, mockAuth, mockDynamoDB } from './helpers'

test.describe('Performance Baselines', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page)
    await mockDynamoDB(page, { Items: [] })
    await setUser(page)
  })

  test('initial page load completes within 3 seconds', async ({ page }) => {
    await page.goto('/e2e.html')
    const domContentLoaded = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
      return nav.domContentLoadedEventEnd
    })
    expect(domContentLoaded).toBeLessThan(3000)
  })

  test('My Ideas view renders within 2 seconds of navigation', async ({ page }) => {
    await page.goto('/e2e.html')
    const start = Date.now()
    await page.getByRole('link', { name: 'My Ideas' }).click()
    await expect(page.getByRole('heading', { name: 'My Ideas' })).toBeVisible()
    expect(Date.now() - start).toBeLessThan(2000)
  })

  test('Admin Table view renders within 2 seconds of navigation', async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await page.goto('/e2e.html')
    const start = Date.now()
    await page.getByRole('link', { name: 'Admin Table' }).click()
    await expect(page.getByRole('heading', { name: 'Admin Table' })).toBeVisible()
    expect(Date.now() - start).toBeLessThan(2000)
  })
})
