/**
 * The window never moves under what opens in it. A box that only cuts what is past its edge can
 * still be scrolled by code (a list bringing its chosen row into view scrolls every box around
 * it), so one that holds more than its height slides the side, the tabs and the chat up under the
 * title bar and leaves them there. In a long chat's window no such box has anywhere to go, and the
 * model picker opened, walked by the keys and shut leaves every part where it stood.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const CHAT = '/?window=chat&story=long&appearance=dark'

/** The boxes that cut and yet can be scrolled, or have been: each with how far. */
const loose = async (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('body, body *'))
      .filter((box) => getComputedStyle(box).overflowY === 'hidden' && box.clientHeight > 120)
      .filter((box) => box.scrollHeight > box.clientHeight + 1 || box.scrollTop !== 0)
      .map((box) => `${box.className}: ${box.scrollHeight - box.clientHeight}px to go`),
  )

/** Where the window's parts stand. */
const places = async (page: Page) =>
  Promise.all(
    ['#side-views', '.lx-work-tabs', '.lx-composer', '.lx-side-foot'].map(async (part) => {
      const box = await page.locator(part).first().boundingBox()
      return [part, box?.y] as const
    }),
  )

for (const [room, height] of [
  ['tall', 900],
  ['short', 560],
] as const)
  test(`a long chat's window stands still under the model picker, ${room}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height })
    await page.goto(CHAT)
    await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
    expect(await loose(page)).toEqual([])
    const before = await places(page)

    await page.locator('.lx-composer button[aria-label^="Model:"]').click()
    const list = page.getByRole('listbox', { name: 'Models' })
    await list.waitFor()
    expect(await places(page)).toEqual(before)
    await page.getByRole('tab', { name: /OpenCode/ }).click()
    for (let press = 0; press < 30; press += 1) await page.keyboard.press('ArrowDown')
    expect(await places(page)).toEqual(before)
    await page.keyboard.press('Escape')
    await list.waitFor({ state: 'detached' })
    expect(await places(page)).toEqual(before)
    expect(await loose(page)).toEqual([])
  })

test('code cannot slide the window’s own frame', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(CHAT)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  const slid = await page.evaluate(() => {
    const tall = document.createElement('div')
    tall.style.cssText = 'position:absolute;top:0;width:1px;height:4000px'
    const row = document.querySelector('.lx-work-row')
    row?.append(tall)
    tall.scrollIntoView({ block: 'end' })
    return ['.lx-window-page', '.lx-work-row'].map(
      (frame) => document.querySelector(frame)?.scrollTop ?? 0,
    )
  })
  expect(slid).toEqual([0, 0])
})
