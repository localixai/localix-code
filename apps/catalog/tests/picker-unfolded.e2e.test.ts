/**
 * The model picker under a finger on a wide screen (a phone unfolded, a tablet): its agents stand
 * in a column beside their pages, and the one mark that moves with the pages stands under the
 * chosen agent's row, as it does under the chip of a narrow screen's strip.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { carry, handsOn, lift } from './support/fingers.ts'

const FOLDED = { width: 390, height: 844 }
const UNFOLDED = { width: 750, height: 832 }

test.use({ viewport: UNFOLDED, hasTouch: true, isMobile: true })

/** Whether each edge of the mark, as it is cut, is the chosen agent's, to the pixel a row's place is
 *  rounded to; null without a mark. */
const under = (page: Page) =>
  page.evaluate(() => {
    const mark = document.querySelector('.lx-model-side-glide')
    const chosen = document.querySelector('.lx-model-side-row[aria-selected="true"]')
    const cut = /inset\(([^r)]*)/.exec(mark ? getComputedStyle(mark).clipPath : '')?.[1]
    if (!mark || !chosen || cut === undefined) return null
    const [top = 0, right = top, bottom = top, left = right] = cut
      .trim()
      .split(/\s+/)
      .map(parseFloat)
    const [box, row] = [mark.getBoundingClientRect(), chosen.getBoundingClientRect()]
    return [
      box.top + top - row.top,
      box.right - right - row.right,
      box.bottom - bottom - row.bottom,
      box.left + left - row.left,
    ].map((each) => Math.abs(each) <= 1)
  })

const UNDER_IT = [true, true, true, true]

async function open(page: Page) {
  await page.goto('/?window=chat&story=long&appearance=light')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await page.locator('.lx-composer button[aria-label^="Model:"]').tap()
  await expect.poll(() => page.locator('.lx-model-track .lx-model-list').count()).toBeGreaterThan(1)
}

const tabs = (page: Page) => page.getByRole('tablist', { name: 'Agents' }).getByRole('tab')

test('the mark stands under the chosen agent of the column, pressed or swiped to', async ({
  page,
}) => {
  await open(page)
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
  await tabs(page).last().tap()
  await expect(tabs(page).last()).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
  await tabs(page).nth(1).tap()
  await expect(tabs(page).nth(1)).toHaveAttribute('aria-selected', 'true')
  const hands = await handsOn(page)
  await carry(hands, [[690, 420]], [[330, 428]])
  await lift(hands)
  await expect(tabs(page).nth(2)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
})

test('a phone unfolded and folded with the picker open keeps the mark in its place', async ({
  page,
}) => {
  await page.setViewportSize(FOLDED)
  await open(page)
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
  await page.setViewportSize(UNFOLDED)
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
  // The strip's own length is not left behind: a column does not scroll sideways.
  const list = page.locator('.lx-model-side')
  expect(await list.evaluate((side) => side.scrollWidth - side.clientWidth)).toBe(0)
  await page.setViewportSize(FOLDED)
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
})

test('a chosen agent below the edge of a low column is brought into sight', async ({ page }) => {
  await page.setViewportSize({ width: 832, height: 380 })
  await open(page)
  for (let at = 0, last = (await tabs(page).count()) - 1; at < last; at += 1) {
    const next = tabs(page).nth(at + 1)
    await next.evaluate((tab: HTMLElement) => tab.click())
    await expect(next).toHaveAttribute('aria-selected', 'true')
  }
  await expect(tabs(page).last()).toBeInViewport({ ratio: 1 })
  await expect.poll(() => under(page)).toEqual(UNDER_IT)
})
