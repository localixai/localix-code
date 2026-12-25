/**
 * A subagent's own work on a phone, as a person goes in and out of it: one head, the window's top
 * line, that names it and how it stands; Back there and the system's Back lead to the chat; its name
 * turns to another; and the foot leads back with the caret in the chat's field.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const line = (page: Page) => page.locator('.lx-title-line')
const layer = (page: Page) => page.locator('.lx-subagent-layer')

async function inside(page: Page): Promise<void> {
  await page.goto('/?window=chat&story=subagents&appearance=dark')
  await page.getByRole('button', { name: 'Open explore' }).first().tap()
  await expect(layer(page)).toBeVisible()
}

test('the top line is its one head, and its Back leads to the chat', async ({ page }) => {
  await inside(page)
  await expect(line(page)).toContainText('explore')
  await expect(line(page)).toContainText(/Running · .* · 2 steps/)
  await expect(page.getByRole('button', { name: 'Back' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Show the sidebar' })).toHaveCount(0)
  await line(page).getByRole('button', { name: 'Back' }).tap()
  await expect(layer(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show the sidebar' })).toHaveCount(1)
})

test('the system’s Back takes the same step', async ({ page }) => {
  await inside(page)
  await page.goBack()
  await expect(layer(page)).toHaveCount(0)
})

test('its name turns to another subagent, in place', async ({ page }) => {
  await inside(page)
  await line(page).getByRole('button', { name: 'explore, Subagents' }).tap()
  await page.getByRole('menuitemradio', { name: /^plan/ }).tap()
  await expect(line(page)).toContainText('plan')
  await line(page).getByRole('button', { name: 'Back' }).tap()
  await expect(layer(page)).toHaveCount(0)
})

test('the foot leads to the chat, the caret in its field, and holds this one’s Stop', async ({
  page,
}) => {
  await inside(page)
  await expect(page.getByRole('button', { name: 'Stop explore' })).toHaveCount(1)
  await expect(page.locator('.lx-git-chips')).toHaveCount(0)
  await page.getByRole('button', { name: 'Write in the chat…' }).tap()
  await expect(layer(page)).toHaveCount(0)
  await expect(page.locator('.lx-composer-input')).toBeFocused()
})
