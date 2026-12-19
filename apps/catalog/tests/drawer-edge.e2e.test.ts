/**
 * A phone's drawer holds one left edge (`styles/drawer.css`): a day's name, each chat's words and
 * Other Sessions' line, which stands where a day's name does, all start on it, and that line is
 * drawn in the day names' type. Measured in the window's frame at a phone's width, whose side
 * holds sessions localixd found (`window-frame.tsx`).
 */
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'

test.use({ viewport: { width: 380, height: 800 }, hasTouch: true })

/** Where an element's own words start (its box past its left padding), and its type. */
const placed = (at: Locator) =>
  at.first().evaluate((node) => {
    const style = getComputedStyle(node)
    return {
      left: node.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft),
      look: `${style.fontSize}/${style.fontWeight}/${style.color}`,
    }
  })

test('Other Sessions stands on the drawer’s edge, in the day names’ type', async ({ page }) => {
  await page.goto('/?window=no-project&appearance=dark')
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  const drawer = page.locator('.lx-nav-glass')
  const others = drawer.locator('.lx-other-sessions > .lx-fold-line')
  await expect(others).toBeVisible()
  const day = await placed(drawer.locator('.lx-group-label'))
  const lead = await placed(drawer.locator('.lx-row-lead'))
  const line = await placed(others)
  expect(lead.left).toBe(day.left)
  expect(line.left).toBe(day.left)
  expect(line.look).toBe(day.look)
})
