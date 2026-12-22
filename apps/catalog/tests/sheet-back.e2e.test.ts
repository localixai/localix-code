/**
 * A page opened in a sheet goes back by a swipe to the right across it, under a real finger: it
 * follows, uncovers the page it came from, and one let go early stays. The sheet itself stands.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { carry, handsOn, lift, settled } from './support/fingers.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

async function modePage(page: Page) {
  await page.goto('/?window=chat&story=long&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await page.locator('.lx-composer button[aria-label^="Model:"]').tap()
  await page.getByRole('group', { name: 'Agent options' }).getByText('Mode', { exact: true }).tap()
  const mode = page.getByRole('group', { name: 'Mode', exact: true }).last()
  await expect(mode).toBeVisible()
  // It has come to rest.
  await expect.poll(async () => Math.round((await mode.boundingBox())?.x ?? -1)).toBe(0)
  const box = await mode.boundingBox()
  if (box === null) throw new Error('no page')
  return { mode, y: box.y + box.height - 60, top: box.y }
}

test('a swipe across a sheet’s page takes it back, the sheet standing', async ({ page }) => {
  const { mode, y, top } = await modePage(page)
  const hands = await handsOn(page)
  await carry(hands, [[90, y]], [[340, y + 20]])
  await settled(page)
  const held = await mode.boundingBox()
  expect(held?.x ?? 0).toBeGreaterThan(200)
  expect(Math.abs((held?.y ?? 0) - top)).toBeLessThan(1)
  await lift(hands)
  await expect(mode).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Agent options' })).toBeInViewport()
})

test('one let go early stays', async ({ page }) => {
  const { mode, y } = await modePage(page)
  const hands = await handsOn(page)
  await carry(hands, [[90, y]], [[150, y]])
  // Held still, it is no flick.
  await page.waitForTimeout(150)
  await lift(hands)
  await expect.poll(async () => Math.round((await mode.boundingBox())?.x ?? -1)).toBe(0)
  await expect(mode).toBeVisible()
})
