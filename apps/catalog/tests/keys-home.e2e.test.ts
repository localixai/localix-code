/**
 * The keys nobody holds are the chat's, in a browser's own hands: which element a press leaves them with, where a letter goes
 * that is typed at nothing, and what Select All chooses then (`composer/keys-home.ts`).
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const FIELD = '.lx-composer-input'

const opened = async (page: Page) => {
  await page.setViewportSize({ width: 1280, height: 860 })
  await page.goto('/?window=chat&story=long&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached', timeout: 15_000 })
  await expect(page.locator(FIELD)).toBeVisible()
}
const chosen = (page: Page) => page.evaluate(() => document.getSelection()?.toString() ?? '')

test('a chat that is opened has the caret, with nothing pressed', async ({ page }) => {
  await opened(page)
  await expect(page.locator(FIELD)).toBeFocused()
  await page.keyboard.type('hello')
  await expect(page.locator(FIELD)).toHaveText('hello')
})

test('no press on the frame takes the caret away, and one on its ground gives it', async ({
  page,
}) => {
  await opened(page)
  const field = page.locator(FIELD)
  await field.pressSequentially('one two')
  await page.locator('.lx-composer button.lx-send').click()
  await expect(field).toBeFocused()
  await field.blur()
  const foot = (await page.locator('.lx-composer-foot').boundingBox()) ?? null
  if (foot === null) throw new Error('no foot')
  await page.mouse.click(foot.x + foot.width / 2, foot.y + foot.height / 2)
  await expect(field).toBeFocused()
})

test('a word pressed in the conversation is left alone, and what is typed next goes to the field', async ({
  page,
}) => {
  await opened(page)
  const field = page.locator(FIELD)
  await field.pressSequentially('one')
  await page.locator('.lx-markdown p').last().click()
  await expect(field).not.toBeFocused()
  await page.keyboard.type(' two')
  await expect(field).toBeFocused()
  await expect(field).toHaveText('one two')
  await page.locator('.lx-markdown p').last().click()
  await page.keyboard.press('ControlOrMeta+a')
  expect((await chosen(page)).trim()).toBe('one two')
})

test('words chosen in the conversation stay chosen, to be copied', async ({ page }) => {
  await opened(page)
  await page.locator('.lx-markdown p').last().dblclick()
  expect((await chosen(page)).trim()).not.toBe('')
  await expect(page.locator(FIELD)).not.toBeFocused()
})
