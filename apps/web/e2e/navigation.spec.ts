import { test, expect } from '@playwright/test'
import { setUser, mockAuth, mockDynamoDB, navigateTo } from './helpers'

test.describe('Navigation', () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page)
    await mockDynamoDB(page, { Items: [] })
  })

  test('regular user sees 2 nav items', async ({ page }) => {
    await setUser(page, { groups: [] })
    await page.goto('/e2e.html')
    await expect(page.getByRole('link', { name: 'Submit Idea' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'My Ideas' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Admin Table' })).not.toBeVisible()
    await expect(page.getByRole('link', { name: 'Scoring History' })).not.toBeVisible()
  })

  test('admin sees 4 nav items', async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await page.goto('/e2e.html')
    await expect(page.getByRole('link', { name: 'Submit Idea' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'My Ideas' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Admin Table' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Scoring History' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Leadership Portal' })).not.toBeVisible()
  })

  test('leadership sees all 5 nav items', async ({ page }) => {
    await setUser(page, { groups: ['leadership'] })
    await page.goto('/e2e.html')
    await expect(page.getByRole('link', { name: 'Submit Idea' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'My Ideas' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Admin Table' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Leadership Portal' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Scoring History' })).toBeVisible()
  })

  test('clicking My Ideas navigates to my ideas view', async ({ page }) => {
    await setUser(page)
    await page.goto('/e2e.html')
    await navigateTo(page, 'My Ideas')
    await expect(page.getByRole('heading', { name: 'My Ideas' })).toBeVisible()
  })

  test('clicking Admin Table navigates to admin view', async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await page.goto('/e2e.html')
    await navigateTo(page, 'Admin Table')
    await expect(page.getByRole('heading', { name: 'Admin Table' })).toBeVisible()
  })

  test('clicking Leadership Portal navigates to leadership view', async ({ page }) => {
    await setUser(page, { groups: ['leadership'] })
    await page.goto('/e2e.html')
    await navigateTo(page, 'Leadership Portal')
    await expect(page.getByRole('heading', { name: 'Leadership Portal' })).toBeVisible()
  })

  test('clicking Scoring History navigates to scoring history view', async ({ page }) => {
    await setUser(page, { groups: ['admins'] })
    await page.goto('/e2e.html')
    await navigateTo(page, 'Scoring History')
    await expect(page.getByRole('heading', { name: 'Scoring History' })).toBeVisible()
  })

  test('app header shows Idea Fairy branding', async ({ page }) => {
    await setUser(page)
    await page.goto('/e2e.html')
    await expect(page.getByText('🧚 Idea Fairy')).toBeVisible()
  })
})
