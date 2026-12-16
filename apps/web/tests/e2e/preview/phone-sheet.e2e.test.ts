/**
 * A menu under a finger is the ui's one bottom sheet (`Drawer`): a tap on the veil above it
 * shuts it, and the page under it takes none. Run in Chromium and WebKit, which stand in for a
 * touch screen; its drag is `phone-sheet-drag.e2e.test.ts`.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3 })

const sheet = (page: Page) => page.locator('.lx-drawer[data-vaul-drawer]')

/** The composer's + opens its menu, a bottom sheet under a finger. */
async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Add to the message', exact: true }).click()
  await expect(sheet(page)).toBeVisible()
  // The sheet's rise ends before a finger takes it.
  await page.waitForTimeout(400)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
})

test('a tap above the sheet shuts it, and the page under it takes none', async ({ page }) => {
  await openMenu(page)
  await page.mouse.click(195, 300)
  await expect(sheet(page)).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible()
})
