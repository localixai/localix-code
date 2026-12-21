/**
 * A phone's drawer holds one left edge (`styles/drawer.css`): a day's name and each chat's words
 * start on it. Measured in the window's frame at a phone's width (`window-frame.tsx`).
 */
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'

test.use({ viewport: { width: 380, height: 800 }, hasTouch: true })

/** Where an element's own words start: its box past its left padding. */
const left = (at: Locator) =>
  at.first().evaluate((node) => {
    const style = getComputedStyle(node)
    return node.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft)
  })

test('a day’s name and each chat’s words share the drawer’s edge', async ({ page }) => {
  await page.goto('/?window=no-project&appearance=dark')
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  const drawer = page.locator('.lx-nav-glass')
  await expect(drawer.locator('.lx-group-label').first()).toBeVisible()
  expect(await left(drawer.locator('.lx-row-lead'))).toBe(
    await left(drawer.locator('.lx-group-label')),
  )
})
