/**
 * The model picker's agents turned by a finger: a swipe across the models brings the next agent's,
 * the strip follows, the sheet stands, and a press on the strip still goes anywhere.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { carry, handsOn, lift, settled } from './support/fingers.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const chosen = (page: Page) =>
  page.getByRole('tablist', { name: 'Agents' }).locator('[aria-selected="true"]')

test('a swipe turns to the next agent and back, the sheet standing', async ({ page }) => {
  await page.goto('/?window=chat&story=long&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await page.locator('.lx-composer button[aria-label^="Model:"]').tap()
  const tabs = page.getByRole('tablist', { name: 'Agents' }).getByRole('tab')
  const panel = page.locator('.lx-model-panel')
  await expect(chosen(page)).toHaveCount(1)
  // The sheet has come to rest, and the pages beside the one in use are drawn.
  await expect.poll(() => page.locator('.lx-model-track .lx-model-list').count()).toBeGreaterThan(1)
  await page.waitForTimeout(500)
  const top = (await panel.boundingBox())?.y ?? 0
  const height = (await panel.boundingBox())?.height
  const names = await tabs.allInnerTexts()
  const first = names.indexOf(await chosen(page).innerText())
  const pages = page.locator('.lx-model-track > .lx-model-main')
  const hands = await handsOn(page)

  await carry(hands, [[330, 420]], [[90, 432]])
  await settled(page)
  const next = await pages.nth(first + 1).boundingBox()
  expect(next?.x ?? 0).toBeLessThan(190)
  await expect(pages.nth(first + 1)).toBeVisible()
  await lift(hands)
  await expect(tabs.nth(first + 1)).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => (await pages.nth(first + 1).boundingBox())?.x).toBe(0)
  expect((await panel.boundingBox())?.y).toBe(top)
  expect((await panel.boundingBox())?.height).toBe(height)

  await carry(hands, [[90, 420]], [[330, 420]])
  await lift(hands)
  await expect(tabs.nth(first)).toHaveAttribute('aria-selected', 'true')

  await tabs.first().tap()
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true')
  await expect(pages.first()).toBeInViewport()
  await expect(pages.nth(first)).not.toBeInViewport()
})

for (const [way, end] of [
  ['down', 440],
  ['up', 300],
] as const)
  test(`going ${way} too, the pages land with no jump and the sheet never moves`, async ({
    page,
  }) => {
    await page.goto('/?window=chat&story=long&appearance=dark')
    await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
    await page.locator('.lx-composer button[aria-label^="Model:"]').tap()
    await expect
      .poll(() => page.locator('.lx-model-track .lx-model-list').count())
      .toBeGreaterThan(1)
    await page.waitForTimeout(500)
    const hands = await handsOn(page)
    const first = await page
      .getByRole('tablist', { name: 'Agents' })
      .getByRole('tab')
      .evaluateAll((tabs) => tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'))
    // Every frame from here: where the page coming in stands, and how high the sheet does.
    await page.evaluate((next) => {
      const told: { x: number; y: number; at: number }[] = []
      Object.assign(window, { told })
      const read = (at: number) => {
        const coming = document.querySelectorAll('.lx-model-track > .lx-model-main')[next]
        const panel = document.querySelector('.lx-model-panel')
        if (coming && panel)
          told.push({ x: coming.getBoundingClientRect().x, y: panel.getBoundingClientRect().y, at })
        requestAnimationFrame(read)
      }
      requestAnimationFrame(read)
    }, first + 1)
    // Up or down as well as across, as a thumb goes, and past half a page, which turns it however
    // slowly a busy machine carries the finger.
    await carry(hands, [[330, 380]], [[110, end]])
    await settled(page)
    await lift(hands)
    await expect(
      page
        .getByRole('tablist', { name: 'Agents' })
        .getByRole('tab')
        .nth(first + 1),
    ).toHaveAttribute('aria-selected', 'true')
    await page.waitForTimeout(300)
    const told = await page.evaluate(
      () => (window as unknown as { told: { x: number; y: number; at: number }[] }).told,
    )
    expect(Math.max(...told.map((each) => each.y)) - Math.min(...told.map((each) => each.y))).toBe(
      0,
    )
    // It only ever comes nearer: never past its place and back.
    const back = told.slice(1).filter((each, at) => each.x > (told[at]?.x ?? 0) + 0.5)
    expect(back).toEqual([])
    expect(Math.min(...told.map((each) => each.x))).toBeGreaterThanOrEqual(0)
  })
