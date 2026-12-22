/**
 * A picture's file in a phone's sheet, under real fingers: a pinch takes the picture up into the
 * one view every picture is looked at in, and the sheet under it stands where it was.
 * Chromium only, as its touch screen takes two fingers.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

type Point = readonly [x: number, y: number]

async function pinch(page: Page, from: readonly Point[], to: readonly Point[]) {
  const hands = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at: readonly Point[]) =>
    hands.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at.map(([x, y], id) => ({ x, y, id })),
    })
  // One finger lands before the other, as a hand's do.
  await send('touchStart', from.slice(0, 1))
  await send('touchStart', from)
  for (let part = 1; part <= 10; part += 1) {
    const at = from.map(([x, y], id): Point => {
      const [toX, toY] = to[id] ?? [x, y]
      return [x + ((toX - x) * part) / 10, y + ((toY - y) * part) / 10]
    })
    await send('touchMove', at)
    await page.waitForTimeout(16)
  }
  return { lift: () => send('touchEnd', []) }
}

test('a pinch on a picture’s file brings it closer, and the sheet stands', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Files' }).click()
  await page.getByRole('treeitem').filter({ hasText: 'graph.svg' }).first().click()
  const sheet = page.locator('.lx-drawer').filter({ has: page.locator('.lx-media-picture') })
  const small = sheet.getByRole('img', { name: 'graph.svg' })
  await expect(small).toBeInViewport({ ratio: 1 })
  await page.waitForTimeout(700)
  const box = await small.boundingBox()
  const stood = await sheet.boundingBox()
  if (box === null || stood === null) throw new Error('no picture in a sheet')
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]

  const hand = await pinch(
    page,
    [
      [x - 30, y - 20],
      [x + 30, y + 40],
    ],
    [
      [x - 110, y - 160],
      [x + 110, y + 200],
    ],
  )
  const large = page.locator('.lx-picture-large')
  await expect
    .poll(async () => (await large.boundingBox())?.width ?? 0)
    .toBeGreaterThan(box.width * 2)
  expect(await sheet.boundingBox()).toEqual(stood)
  await hand.lift()
  await expect(large).toBeVisible()
  await page.goBack()
  await expect(page.locator('.lx-picture-view')).toHaveCount(0)
  // Back took the picture alone: its file is still open in the sheet.
  await expect(small).toBeVisible()
  expect(await sheet.boundingBox()).toEqual(stood)
})
