/**
 * A menu under a finger is the ui's one bottom sheet (`Drawer`), dragged by a finger: a short
 * drag springs back, one past its share shuts it; a file's sheet over the drawer shuts by a swipe
 * down too, and leaves the drawer as it was. In Chromium, whose emulated pointer the drag
 * follows (`playwright.config.ts` leaves it out of WebKit).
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

/** A finger on the sheet's grip, drawn down by `by` pixels in steps a frame apart. */
async function dragDown(page: Page, by: number) {
  const box = await sheet(page).boundingBox()
  if (box === null) throw new Error('no sheet')
  const x = box.x + box.width / 2
  const y = box.y + 8
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(x, y + (by * step) / 12)
    await page.waitForTimeout(16)
  }
  await page.mouse.up()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
})

test('a short drag springs back; a long one shuts the menu', async ({ page }) => {
  await openMenu(page)
  await dragDown(page, 12)
  await page.waitForTimeout(500)
  await expect(sheet(page)).toBeVisible()
  await dragDown(page, 300)
  await expect(sheet(page)).toBeHidden()
})

/** The document's sheet. */
const docSheet = (page: Page) => page.locator('.lx-phone-sheet[data-vaul-drawer]')

test('a file’s sheet: a swipe down shuts it, and the drawer under it stays', async ({ page }) => {
  test.setTimeout(60_000)
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Files' }).click()
  await page.getByRole('treeitem').filter({ hasText: 'notes.md' }).first().click()
  await expect(docSheet(page)).toBeVisible()
  await page.waitForTimeout(400)
  const box = await docSheet(page).boundingBox()
  if (box === null) throw new Error('no sheet')
  const x = box.x + box.width / 2
  const y = box.y + 30
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(x, y + (400 * step) / 12)
    await page.waitForTimeout(16)
  }
  await page.mouse.up()
  await expect(docSheet(page)).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
})
