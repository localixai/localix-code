/**
 * A card a glyph shows opens as the pointer allows: pointed at with a mouse, tapped with a finger. Under a finger a hover opens nothing: the pointer a tap leaves behind comes to stand on
 * the ring as the drawer slides away, and a sheet nobody asked for covered Settings.
 */
import { expect, test } from '@playwright/test'

const CHAT = '/?story=long&appearance=dark'
const RING = '.lx-usage-button'

test.describe('under a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a hover opens nothing, a tap the sheet', async ({ page }) => {
    await page.goto(CHAT)
    const ring = page.locator(RING)
    await ring.hover()
    await page.waitForTimeout(300)
    await expect(page.locator('.lx-drawer')).toHaveCount(0)
    await ring.tap()
    await expect(page.locator('.lx-usage-sheet')).toBeVisible()
  })

  test('a tap on a turn’s tokens opens their card and leaves it open, and another shuts it', async ({
    page,
  }) => {
    await page.goto(CHAT)
    const tokens = page.locator('.lx-turn-metrics-button').last()
    await tokens.tap()
    await page.waitForTimeout(300)
    await expect(page.locator('.lx-turn-metrics-card')).toBeVisible()
    await tokens.tap()
    await expect(page.locator('.lx-turn-metrics-card')).toHaveCount(0)
  })
})

test('under a mouse a hover opens the card', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.goto(CHAT)
  await page.locator(RING).hover()
  await expect(page.locator('.lx-popover')).toBeVisible()
})

test('a ring that comes under a mouse at rest opens nothing, until that moves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.goto(CHAT)
  const box = await page.locator(RING).boundingBox()
  if (box === null) throw new Error('no ring')
  const [x, y] = [box.x + box.width / 2 - 80, box.y + box.height / 2]
  await page.mouse.move(x, y)
  // What stood there went, as Stop does at a turn's end, and the ring takes its place.
  await page.addStyleTag({ content: '.lx-usage { position: relative; left: -80px; z-index: 1 }' })
  await page.waitForTimeout(400)
  await expect(page.locator('.lx-popover')).toHaveCount(0)
  await page.mouse.move(x + 2, y)
  await expect(page.locator('.lx-popover')).toBeVisible()
})
