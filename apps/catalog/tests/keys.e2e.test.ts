/**
 * The keys a browser itself answers, where a unit test cannot stand in for it: Space presses the
 * button it is on, and Tab steps to what is under the model picker's list and to a session's "…".
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const drawn = async (page: Page, address: string) => {
  await page.goto(address)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached', timeout: 15_000 })
}

test('Space on Skip answers nothing: the question stays the first', async ({ page }) => {
  await drawn(page, '/?story=questions&width=720&height=720')
  await expect(page.locator('.lx-ask-progress')).toHaveText(/^1 of/)
  await page.getByRole('button', { name: 'Skip' }).last().focus()
  await page.keyboard.press('Space')
  await expect(page.locator('.lx-ask-progress')).toHaveText(/^1 of/)
})

test('a question answered by a click leaves the keys with the next one', async ({ page }) => {
  await drawn(page, '/?story=questions&width=720&height=720')
  await page.locator('.lx-choice').nth(1).click()
  await expect(page.locator('.lx-ask-progress')).toHaveText(/^2 of/)
  await expect(page.locator('.lx-ask')).toBeFocused()
})

test('Tab goes from the picker to Mode, whose page opens by Return and shuts by Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await drawn(page, '/?window=chat&story=long&appearance=dark')
  await page.locator('.lx-composer button[aria-label^="Model:"]').click()
  const search = page.locator('.lx-model-search input')
  await expect(search).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('.lx-model-side-row[data-focused]')).toHaveCount(1)
  await page.keyboard.press('Tab')
  await expect(page.locator('.lx-option-chip').first()).toBeFocused()
  await expect(page.locator('.lx-model-side-row[data-focused]')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(page.locator('.lx-option-page')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
})

test('Tab goes from a session to its "…", which shows', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await drawn(page, '/?window=chat-offline&appearance=dark')
  await page.locator('.lx-session-row[data-managed] .lx-session-button').first().focus()
  await page.keyboard.press('Tab')
  const menu = page.locator('.lx-row-menu:focus')
  await expect(menu).toHaveCount(1)
  await expect(menu).toHaveCSS('opacity', '1')
})
