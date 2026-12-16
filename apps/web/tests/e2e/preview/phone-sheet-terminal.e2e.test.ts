/**
 * New Terminal on a phone (390×844 under a finger), against the preview's real machine over the
 * relay, whose answer comes a while after the press: the drawer's Terminals → New Terminal rises
 * the new shell in the document's sheet, ready to type into; Back shuts it to the drawer, and New
 * Terminal again rises a second shell, never the first one again or nothing.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3 })

/** The document's sheet. */
const docSheet = (page: Page) => page.locator('.lx-phone-sheet[data-vaul-drawer]')

/** The shell in the sheet, once it runs: its field takes keys. */
const shell = (page: Page) =>
  docSheet(page)
    .locator('.lx-tty-view')
    .getByRole('textbox', { name: /^Type into / })

/** The terminals the drawer lists, past its New Terminal. */
const listed = (page: Page) =>
  page
    .getByRole('tabpanel', { name: 'Terminals' })
    .locator('.lx-session-button')
    .filter({ hasNotText: 'New Terminal' })

test('New Terminal rises its own shell in the sheet, each time', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Terminals', exact: true }).click()
  // The pages' row settles on Terminals before a row in it is pressed.
  await page.waitForTimeout(600)
  const panel = page.getByRole('tabpanel', { name: 'Terminals' })
  const newTerminal = panel.getByRole('button', { name: 'New Terminal' })
  await expect(newTerminal).toBeVisible()
  await expect(panel.getByText('Asking for the terminals…')).toHaveCount(0)
  const before = await listed(page).count()

  await newTerminal.click()
  await expect(shell(page)).toBeVisible({ timeout: 15000 })
  const first = await shell(page).getAttribute('aria-label')
  await page.goBack()
  await expect(docSheet(page)).toBeHidden()
  await expect(listed(page)).toHaveCount(before + 1)

  await newTerminal.click()
  await expect(shell(page)).toBeVisible({ timeout: 15000 })
  await expect(listed(page)).toHaveCount(before + 2)
  expect(first).not.toBeNull()

  // Nothing left running from the check: each shell is ended from its own keys.
  await shell(page).pressSequentially('exit')
  await shell(page).press('Enter')
  await page.goBack()
  await expect(docSheet(page)).toBeHidden()
  await listed(page).nth(before).click()
  await expect(shell(page)).toBeVisible({ timeout: 15000 })
  await shell(page).pressSequentially('exit')
  await shell(page).press('Enter')
})
