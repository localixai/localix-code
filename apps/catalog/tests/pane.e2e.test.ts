/**
 * The Pane primitive owns the scrolling of its region: in the catalogue's side, a list longer
 * than the room scrolls in the pane's body, its head stays where it is, and neither the page nor
 * the main part beside it moves (TERM-119: one owner of scrolling per region).
 */
import { expect, test } from '@playwright/test'

test('the body scrolls, the head stays and nothing else moves', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 })
  await page.goto('/?show=list')
  const side = page.locator('.lx-split-side .lx-pane')
  const body = side.locator('.lx-pane-body')
  const head = side.locator('.lx-pane-head')
  const before = await head.boundingBox()
  expect(await body.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true)

  await body.hover()
  await page.mouse.wheel(0, 4000)
  await expect.poll(() => body.evaluate((node) => node.scrollTop)).toBeGreaterThan(0)
  expect(await head.boundingBox()).toEqual(before)
  expect(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0)
  const main = page.locator('.lx-split-main .lx-pane-body')
  expect(await main.evaluate((node) => node.scrollTop)).toBe(0)
})
