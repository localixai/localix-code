/**
 * The app's page with no machine is never a gate: on a wide window and on a phone it is the
 * workspace (the crumbs or the top line, the side or the drawer), with Settings and Machines in
 * reach, and its new chat shows the ways to a machine, each step closed by its back arrow. The page
 * is told a port nothing answers on, so it finds no localixd and never pairs with one.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

/** A port on this computer nothing listens on. */
const NOWHERE = '/?localixd=65530'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** The new chat's ways: the question, the computer's card, its code step and back. */
async function walkTheWays(page: Page, wide: boolean) {
  await expect(page.getByText('Where should your agents run?')).toBeVisible({ timeout: 20000 })
  await expect(page.getByText('Skip for Now')).toHaveCount(0)
  await page.getByRole('button', { name: /^On your computer/ }).click()
  const field = page.getByRole('textbox', { name: 'Code' })
  await expect(field).toBeVisible()
  await expect(page.getByText('localixd devices add --profile owner')).toBeVisible()
  // On a wide window Connect stands right under the field, never at the window's foot; on a
  // phone it is at the thumb.
  const under = await field.boundingBox()
  const connect = await button(page, 'Connect').boundingBox()
  const gap = (connect?.y ?? 0) - ((under?.y ?? 0) + (under?.height ?? 0))
  if (wide) expect(gap).toBeLessThan(80)
  else expect((connect?.y ?? 0) + (connect?.height ?? 0)).toBeGreaterThan(700)
  await button(page, 'Back').click()
  await expect(page.getByText('Where should your agents run?')).toBeVisible()
}

test.describe('a wide window', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('is the workspace, with Settings and Machines in reach', async ({ page }) => {
    await page.goto(NOWHERE)
    await walkTheWays(page, true)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible()
    await page.getByRole('button', { name: /^No Machine/ }).click()
    await page.getByRole('menuitem', { name: 'Computers…' }).click()
    await expect(
      page.getByRole('heading', { name: 'Computers', exact: true, level: 1 }),
    ).toBeVisible()
  })
})

test.describe('a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('is the top line and the drawer, with Settings and Machines in reach', async ({ page }) => {
    await page.goto(NOWHERE)
    // The line names no chat and no place: the screen under it says there is no machine.
    await expect(page.locator('.lx-title-line .lx-line-place')).toHaveCount(0)
    await walkTheWays(page, false)
    await button(page, 'Show the sidebar').click()
    await expect(page.locator('.lx-nav-drawer')).toHaveAttribute('data-open', 'true')
    await page.locator('.lx-nav-drawer').getByLabel('Settings').click()
    await expect(page.locator('.lx-phone-sheet[data-vaul-drawer]')).toHaveAccessibleName('Settings')
    await page.goBack()
    await page
      .locator('.lx-nav-drawer')
      .getByRole('button', { name: /^No Machine/ })
      .click()
    await page.getByRole('menuitem', { name: 'Computers…' }).click()
    await expect(
      page.getByRole('heading', { name: 'Computers', exact: true, level: 1 }),
    ).toBeVisible()
  })
})
