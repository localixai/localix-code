/**
 * A picture shown large, under real fingers: it comes at a tap, follows one finger any way and
 * shuts as it is let go out there, comes back when it is not, is brought closer by two fingers and
 * by a double tap, and is then moved within its edges and never shut by that.
 */
import { expect, test } from '@playwright/test'
import type { CDPSession, Page } from '@playwright/test'

import type { Point } from './support/fingers.ts'
import { carry, handsOn, lift, settled } from './support/fingers.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const WIDE = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">
  <rect width="1600" height="900" fill="#356"/><circle cx="1200" cy="450" r="200" fill="#fc6"/></svg>`

const MIDDLE: Point = [195, 422]

const large = (page: Page) => page.locator('.lx-picture-view')

/** Where the large picture's middle is and how wide it is drawn, once a finger's last move, which
 *  the browser tells with its next frame, is drawn. */
async function drawn(page: Page) {
  await settled(page)
  const box = await page.locator('.lx-picture-large').boundingBox()
  if (box === null) throw new Error('no large picture')
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width }
}

const rests = (page: Page, width: number) =>
  expect.poll(async () => Math.round((await drawn(page)).width)).toBe(width)

async function opened(page: Page): Promise<CDPSession> {
  await page.route('https://pictures.invalid/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: WIDE }),
  )
  await page.goto('/?window=chat&story=pictures&appearance=dark')
  const hands = await handsOn(page)
  await page.getByRole('img', { name: 'The picker before' }).tap()
  await rests(page, 390)
  return hands
}

for (const [way, by] of [
  ['down', [0, 170]],
  ['up', [0, -170]],
  ['left', [-150, 0]],
  ['right and up', [120, -120]],
] as const)
  test(`carried ${way} and let go it shuts`, async ({ page }) => {
    const hands = await opened(page)
    await carry(hands, [MIDDLE], [[MIDDLE[0] + by[0], MIDDLE[1] + by[1]]])
    const held = await drawn(page)
    expect(held.width).toBeLessThan(390)
    // The point taken stays under the finger: the middle was taken, so the middle is there.
    expect(Math.abs(held.x - MIDDLE[0] - by[0])).toBeLessThan(3)
    expect(Math.abs(held.y - MIDDLE[1] - by[1])).toBeLessThan(3)
    await lift(hands)
    await expect(large(page)).toHaveCount(0)
    // It is gone back into the page, which is the same chat.
    await expect(page.getByRole('img', { name: 'The picker before' })).toBeVisible()
  })

test('carried a little and held still it comes back', async ({ page }) => {
  const hands = await opened(page)
  await carry(hands, [MIDDLE], [[MIDDLE[0] + 30, MIDDLE[1] + 40]])
  await page.waitForTimeout(150)
  await lift(hands)
  await rests(page, 390)
  await expect(large(page)).toHaveCount(1)
})

test('two fingers bring it closer, and one then moves it and never shuts it', async ({ page }) => {
  const hands = await opened(page)
  await carry(
    hands,
    [
      [155, 422],
      [235, 422],
    ],
    [
      [75, 422],
      [315, 422],
    ],
  )
  await lift(hands)
  await rests(page, 1170)
  const before = await drawn(page)
  await carry(hands, [MIDDLE], [[MIDDLE[0] + 120, MIDDLE[1]]])
  expect((await drawn(page)).x - before.x).toBeGreaterThan(110)
  await lift(hands)
  await expect.poll(async () => (await drawn(page)).x).toBeLessThanOrEqual(585.5)
  await rests(page, 1170)
})

test('a double tap brings it closer and back; Escape and Close shut it', async ({ page }) => {
  await opened(page)
  const twice = async () => {
    await page.touchscreen.tap(...MIDDLE)
    await page.touchscreen.tap(...MIDDLE)
  }
  await twice()
  await expect.poll(async () => (await drawn(page)).width).toBeGreaterThan(900)
  await page.waitForTimeout(400)
  await twice()
  await rests(page, 390)
  await page.keyboard.press('Escape')
  await expect(large(page)).toHaveCount(0)
  await page.getByRole('img', { name: 'The picker before' }).tap()
  await large(page).getByRole('button', { name: 'Close' }).tap()
  await expect(large(page)).toHaveCount(0)
})

test('two fingers on the small picture take it up and bring it closer in one gesture', async ({
  page,
}) => {
  await page.route('https://pictures.invalid/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: WIDE }),
  )
  await page.goto('/?window=chat&story=pictures&appearance=dark')
  const picture = page.getByRole('img', { name: 'The picker before' })
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await expect(picture).toBeInViewport({ ratio: 1 })
  await page.waitForTimeout(500)
  const small = await picture.boundingBox()
  if (small === null) throw new Error('no small picture')
  const [x, y] = [small.x + small.width / 2, small.y + small.height / 2]
  const hands = await handsOn(page)
  await carry(
    hands,
    [
      [x - 40, y],
      [x + 40, y],
    ],
    [
      [x - 100, y],
      [x + 100, y],
    ],
  )
  const held = await drawn(page)
  expect(held.width).toBeGreaterThan(small.width * 2)
  // The point between the fingers stays between them.
  expect(Math.abs(held.x - x)).toBeLessThan(4)
  expect(Math.abs(held.y - y)).toBeLessThan(4)
  await lift(hands)
  await expect(large(page)).toHaveCount(1)
  await expect.poll(async () => (await drawn(page)).width).toBeGreaterThan(small.width * 2)
})
