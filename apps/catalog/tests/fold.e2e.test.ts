/**
 * A phone folded or unfolded while something is open: the window turns from a phone's layout to
 * the wide one and back, and the person's place stays. The page of Settings stands where it was
 * read and on the page opened in it, the search stands over the title bar's again, a chat read
 * in its middle stays on the message read, and a log followed stays at its newest line.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { settled } from './support/fingers.ts'

const FOLDED = { width: 390, height: 844 }
const UNFOLDED = { width: 750, height: 832 }

test.use({ viewport: UNFOLDED, hasTouch: true, isMobile: true })

async function open(page: Page, url: string): Promise<void> {
  await page.goto(`${url}&appearance=dark`)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await settled(page)
}

async function turn(page: Page, size: typeof FOLDED): Promise<void> {
  await page.setViewportSize(size)
  const laidOut = size === FOLDED ? '.lx-window[data-phone]' : '.lx-window:not([data-phone])'
  await page.locator(laidOut).waitFor()
  await settled(page)
}

test('Settings stays where its page is read', async ({ page }) => {
  await open(page, '/?window=computers&press=Settings&press=General')
  const section = page.locator('.lx-layer-main .lx-settings-page')
  await section.evaluate((node) => (node.scrollTop = 120))
  for (const size of [FOLDED, UNFOLDED]) {
    await turn(page, size)
    // As far as it goes at this size, where that is less.
    await expect.poll(() => section.evaluate((node) => node.scrollTop)).toBeGreaterThan(60)
  }
})

test('Settings stays on the page opened in it', async ({ page }) => {
  await open(page, '/?window=computers&press=Settings&press=Computers&press=Build%20box')
  await turn(page, FOLDED)
  await expect(page.locator('.lx-title-line .lx-line-name')).toHaveText('Build box')
  await turn(page, UNFOLDED)
  await expect(page.locator('.lx-crumb[aria-current="page"]')).toHaveText('Build box')
})

test('the search stands over the title bar’s again', async ({ page }) => {
  await open(page, '/?window=chat&story=long&press=Search')
  const palette = page.locator('.lx-palette')
  const before = await palette.boundingBox()
  await turn(page, FOLDED)
  const folded = await palette.boundingBox()
  expect(folded?.width).toBeLessThanOrEqual(FOLDED.width)
  await turn(page, UNFOLDED)
  await expect.poll(() => palette.boundingBox()).toEqual(before)
})

test('a log followed stays at its newest line, its keyboard up and its lines wrapped too', async ({
  page,
}) => {
  await page.setViewportSize(FOLDED)
  await open(page, '/?story=daemon-log-long&press=Advanced&press=Log')
  const left = () =>
    page
      .locator('.lx-dlog-lines')
      .evaluate((list) => Math.round(list.scrollHeight - list.clientHeight - list.scrollTop))
  await expect.poll(left).toBe(0)
  for (const size of [UNFOLDED, { width: 750, height: 416 }, FOLDED]) {
    await page.setViewportSize(size)
    await settled(page)
    expect(await left()).toBeLessThanOrEqual(1)
  }
  await page.getByRole('button', { name: 'Wrap Lines' }).click()
  await settled(page)
  expect(await left()).toBeLessThanOrEqual(1)
})

/** The message at the top of the chat's view, by its row. */
const read = (page: Page) =>
  page.locator('.lx-scroller').evaluate((view) => {
    const top = view.getBoundingClientRect().top
    const row = [...view.querySelectorAll<HTMLElement>('[data-row-id]')].find(
      (each) => each.getBoundingClientRect().bottom >= top,
    )
    return row?.dataset['rowId']
  })

for (const [way, from, to] of [
  ['unfolded', FOLDED, UNFOLDED],
  ['folded', UNFOLDED, FOLDED],
] as const)
  test(`a chat read in its middle stays on the message read, ${way}`, async ({ page }) => {
    await page.setViewportSize(from)
    await open(page, '/?window=chat&story=long')
    await page.locator('.lx-scroller').evaluate((view) => (view.scrollTop -= 1500))
    await settled(page)
    const before = await read(page)
    expect(before).toBeDefined()
    await turn(page, to)
    await expect.poll(() => read(page)).toBe(before)
    await turn(page, from)
    await expect.poll(() => read(page)).toBe(before)
  })
