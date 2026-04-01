import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { setUser, mockAuth, mockDynamoDB } from './helpers'

test.describe('Accessibility', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page)
    await mockDynamoDB(page, { Items: [] })
  })

  test('Submit Idea view has no accessibility violations', async ({ page }) => {
    await setUser(page)
    await page.goto('/e2e.html')
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze()
    expect(results.violations).toEqual([])
  })

  test('My Ideas view has no accessibility violations', async ({ page }) => {
    await setUser(page)
    await page.goto('/e2e.html')
    await page.getByRole('link', { name: 'My Ideas' }).click()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze()
    expect(results.violations).toEqual([])
  })

  test('Admin Table view has no accessibility violations', async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await page.goto('/e2e.html')
    await page.getByRole('link', { name: 'Admin Table' }).click()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze()
    expect(results.violations).toEqual([])
  })

  test('Leadership Portal view has no accessibility violations', async ({ page }) => {
    await setUser(page, { groups: ['leadership'] })
    await page.goto('/e2e.html')
    await page.getByRole('link', { name: 'Leadership Portal' }).click()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze()
    expect(results.violations).toEqual([])
  })

  test('Scoring History view has no accessibility violations', async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await page.goto('/e2e.html')
    await page.getByRole('link', { name: 'Scoring History' }).click()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze()
    expect(results.violations).toEqual([])
  })
})
