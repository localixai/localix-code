/**
 * The Split primitive, in the catalogue's own screen: its side stands beside the main part where
 * the container has room for both, and above it, at the full width, where it has not. The
 * container's width decides, not the window's.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox()
  if (found === null) throw new Error(`${selector} is not drawn`)
  return found
}

/** Where the side goes above: 40rem of the page's root text. Under 40rem of the browser's own 16px
 *  a phone's scale raises the root text (`tokens.css`), so the side is above there whatever the
 *  wide page's 40rem is: the edge is never under 640. */
const PHONE_EDGE = 640
const narrowest = async (page: Page) =>
  Math.max(
    PHONE_EDGE,
    await page.evaluate(
      () => 40 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
    ),
  )

test('beside where there is room, above where there is not', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/?show=list')
  const side = await box(page, '.lx-split-side')
  const main = await box(page, '.lx-split-main')
  expect(side.x + side.width).toBeLessThanOrEqual(main.x + 0.5)
  expect(Math.abs(side.y - main.y)).toBeLessThan(1)

  const edge = await narrowest(page)
  await page.setViewportSize({ width: Math.ceil(edge), height: 800 })
  expect((await box(page, '.lx-split-side')).width).toBeLessThan(edge / 2)

  const narrow = Math.floor(edge) - 1
  await page.setViewportSize({ width: narrow, height: 800 })
  const narrowSide = await box(page, '.lx-split-side')
  const narrowMain = await box(page, '.lx-split-main')
  expect(narrowSide.width).toBeCloseTo(narrow, 0)
  expect(narrowMain.width).toBeCloseTo(narrow, 0)
  expect(narrowSide.y + narrowSide.height).toBeLessThanOrEqual(narrowMain.y + 0.5)
  expect(await page.locator('.lx-split-edge').isVisible()).toBe(false)
})
