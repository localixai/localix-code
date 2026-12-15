/**
 * The board's new card field takes the keys typed right after a click on it, at once: none goes
 * to the chat's composer, which held the keys before the click. A twin's picture once showed the
 * first letters of a task in the composer; this holds the page's part of that.
 */
import { expect, test } from '@playwright/test'

test('keys typed at once after a click on New task go to the field', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await expect(page.getByRole('tablist', { name: 'Chat' }).getByRole('tab')).toBeVisible({
    timeout: 20000,
  })
  const composer = page.locator('.lx-composer-input').first()
  await composer.click()
  await expect(composer).toBeFocused()
  await page.keyboard.press('ControlOrMeta+Shift+B')
  const field = page.getByRole('textbox', { name: 'New card in Backlog' })
  await expect(field).toBeVisible({ timeout: 15000 })
  // As a person does it: the click and the keys with no wait between them.
  await field.click()
  await page.keyboard.type('Fix the login')
  await expect(field).toHaveValue('Fix the login')
  await expect(composer).toHaveValue('')
  // A second time, after the chat took the keys back.
  await composer.click()
  await field.click()
  await page.keyboard.type('Fi')
  await expect(field).toHaveValue('Fix the loginFi')
  await expect(composer).toHaveValue('')
})
