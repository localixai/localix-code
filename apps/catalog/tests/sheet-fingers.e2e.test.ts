/** A sheet is one finger's: two on it move it nowhere, and it never shuts under a pinch. */
import { expect, test } from '@playwright/test'

import { carry, handsOn, lift, settled } from './support/fingers.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('two fingers on a sheet move it nowhere', async ({ page }) => {
  await page.goto('/?window=chat&story=long&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await page.locator('.lx-composer button[aria-label^="Model:"]').tap()
  const panel = page.locator('.lx-model-panel')
  await expect(panel).toBeVisible()
  await page.waitForTimeout(700)
  const before = await panel.boundingBox()
  const hands = await handsOn(page)
  await carry(
    hands,
    [
      [150, 40],
      [240, 300],
    ],
    [
      [150, 200],
      [240, 700],
    ],
  )
  await settled(page)
  expect((await panel.boundingBox())?.y).toBe(before?.y)
  await lift(hands)
  await page.waitForTimeout(400)
  expect(await panel.boundingBox()).toEqual(before)
})
