/**
 * A run of hundreds of calls unfolds as a short one does: only the steps near the view are in the page, for a page with all of
 * them stands still as they open and is slow on every word after. Nothing of that is seen: the chat is as long as with all of
 * them, a step is there wherever one looks, what was opened stays open, and nothing moves under the eyes on the way up, though
 * the failed calls above open by themselves.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const CALLS = 600
/** So many at most are in the page at once, of all the six hundred. */
const MOST = 200

/** The frames in which the browser has told what came near, and that was drawn. */
const rest = (page: Page) =>
  page.evaluate(async () => {
    for (let frame = 0; frame < 6; frame += 1)
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
  })

async function unfold(page: Page) {
  await page.goto('/?window=chat&story=calls-many&appearance=dark')
  const line = page.locator('.lx-activity-line').first()
  await line.click()
  await page.evaluate(async () => {
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((one) => one instanceof CSSTransition)
        .map(async (one) => one.finished),
    )
  })
  await rest(page)
  return line
}

/** What stands at the middle of the view: a step's name, or that there is nothing. */
const looked = (page: Page) =>
  page.evaluate(() => {
    const view = document.querySelector('.lx-scroller')?.getBoundingClientRect()
    if (view === undefined) return 'no chat'
    const at = document.elementFromPoint(view.left + view.width / 2, view.top + view.height / 2)
    return at?.closest('.lx-step') ? 'a step' : `nothing: ${at?.className}`
  })

/** Presses the step nearest the middle of the view whose `aria-expanded` is `was`; its words. */
const pressed = (page: Page, was: 'true' | 'false') =>
  page.evaluate((state) => {
    const view = document.querySelector('.lx-scroller')?.getBoundingClientRect()
    if (view === undefined) throw new Error('no chat')
    const far = (line: Element) =>
      Math.abs(line.getBoundingClientRect().top - view.top - view.height / 2)
    const lines = document.querySelectorAll<HTMLElement>(
      `.lx-step .lx-fold-line[aria-expanded="${state}"]`,
    )
    const [line] = Array.from(lines).toSorted((one, other) => far(one) - far(other))
    if (line === undefined) throw new Error(`no step ${state} is drawn`)
    line.click()
    return line.textContent ?? ''
  }, was)

const scrollTo = async (page: Page, share: number) => {
  await page.locator('.lx-scroller').evaluate((view, to) => {
    const list = view.querySelector('.lx-step-list')?.getBoundingClientRect()
    if (list) view.scrollTop += list.top - view.getBoundingClientRect().top + list.height * to
  }, share)
  await rest(page)
}

for (const { line, ...room } of [
  { viewport: { width: 1100, height: 800 }, line: 24 },
  { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true, line: 36 },
])
  test.describe(`at ${room.viewport.width} px`, () => {
    test.use(room)

    test('only the steps near the view are in the page, and one is wherever one looks', async ({
      page,
    }) => {
      const chain = await unfold(page)
      const steps = page.locator('.lx-step')
      expect(await steps.count()).toBeLessThan(MOST)
      await expect(chain).toBeInViewport()
      const height = await page.locator('.lx-step-list').evaluate((list) => list.clientHeight)
      expect(height).toBeGreaterThanOrEqual(CALLS * line)
      for (const share of [0.2, 0.5, 0.8, 0.98, 0.35]) {
        await scrollTo(page, share)
        expect(await looked(page), `at ${share}`).toBe('a step')
        expect(await steps.count(), `at ${share}`).toBeLessThan(MOST)
      }
    })

    test('Find reads every step, and once it is shut only those near the view are in the page again', async ({
      page,
    }) => {
      await unfold(page)
      const steps = page.locator('.lx-step')
      await page.keyboard.press('ControlOrMeta+f')
      await page.keyboard.type('Read')
      await expect(steps).toHaveCount(CALLS)
      await page.keyboard.press('Escape')
      await rest(page)
      expect(await steps.count()).toBeLessThan(MOST)
      expect(await looked(page)).toBe('a step')
    })

    test('what one opened and what one folded are as they were left', async ({ page }) => {
      await unfold(page)
      await scrollTo(page, 0.5)
      for (const [was, now] of [
        ['false', 'true'],
        // A failed call, which opened by itself.
        ['true', 'false'],
      ] as const) {
        const name = await pressed(page, was)
        const step = page.locator('.lx-step .lx-fold-line', { hasText: name })
        await expect(step).toHaveAttribute('aria-expanded', now)
        await scrollTo(page, 0)
        await scrollTo(page, 0.98)
        await expect(step).toHaveAttribute('aria-expanded', now)
        await scrollTo(page, 0.5)
      }
    })

    test('on the way up nothing moves under the eyes', async ({ page }) => {
      await unfold(page)
      await scrollTo(page, 0.9)
      const view = page.locator('.lx-scroller')
      const box = await view.boundingBox()
      if (box === null) throw new Error('no chat')
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      for (let turn = 0; turn < 12; turn += 1) {
        const seen = await view.evaluateHandle((node) => {
          const { left, top, width } = node.getBoundingClientRect()
          return document.elementFromPoint(left + width / 2, top + 60)?.closest('li') ?? null
        })
        const before = await seen.evaluate(
          (step) => step?.getBoundingClientRect().top ?? Number.NaN,
        )
        await page.mouse.wheel(0, -400)
        await rest(page)
        const after = await seen.evaluate((step) => step?.getBoundingClientRect().top ?? Number.NaN)
        expect(Math.abs(after - before - 400), `turn ${turn}`).toBeLessThanOrEqual(1)
      }
    })
  })
