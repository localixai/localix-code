/**
 * Settings on a phone, entered from a chat and left by Back: every step down (a section, a
 * computer's page) is one Back up, and the last one lands on the chat it was opened over, never
 * on a new one. The gear of the sheet of where the person works opens the computer's page in the
 * sheet itself, and Back there leaves the chat as it was.
 */
import { expect, test } from '@playwright/test'

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  deviceScaleFactor: 3,
})

test('Back from Settings’ deepest page walks up to the chat it was opened over', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const title = page.locator('.lx-title-line .lx-line-name')
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  // A chat of its own, begun on the test machine.
  const fresh = page.url()
  await page.getByRole('textbox', { name: 'Message' }).fill('Hello there')
  await page.getByRole('button', { name: /^Send/ }).click()
  await expect(page).not.toHaveURL(fresh, { timeout: 20000 })
  const opened = page.url()
  // Settings, Computers, the computer's page.
  await button('Show the sidebar').click()
  await page.locator('.lx-nav-capsule').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: /^Computers/ }).click()
  await page
    .getByRole('region', { name: 'Computers' })
    .getByRole('button', { name: /^Test machine/ })
    .click()
  await expect(page.getByText('Running', { exact: true })).toBeVisible()
  // Back, step by step, to the chat.
  await button('Back').click()
  await expect(title).toHaveText('Computers')
  await button('Back').click()
  await expect(title).toHaveText('Settings')
  await button('Back').click()
  await expect(page).toHaveURL(opened)
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible()
  await expect(page.getByText('Hello there').filter({ visible: true }).first()).toBeVisible()
  // The project's pill: the sheet, its gear, the computer's page in it, Back, the sheet shut.
  await page.getByRole('button', { name: /^Project alpha/ }).click()
  const sheet = page.locator('.lx-where-sheet')
  await sheet.getByRole('button', { name: /^Manage / }).click()
  await expect(sheet.getByText('Running', { exact: true })).toBeVisible()
  await expect(sheet.locator('.lx-sheet-name').last()).toHaveText(/Test machine/)
  await sheet.getByRole('button', { name: 'Back', exact: true }).click()
  // The page gone, its step of the history given back, the browser's Back shuts the sheet.
  await expect(sheet.locator('.lx-sheet-stack-page')).toHaveCount(1)
  await page.goBack()
  await expect(sheet).toBeHidden()
  await expect(page).toHaveURL(opened)
  await expect(page.getByText('Hello there').filter({ visible: true }).first()).toBeVisible()
})
