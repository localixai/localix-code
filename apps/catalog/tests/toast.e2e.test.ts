/**
 * A toast lies over what the person does, so it stays a small card whatever it has to say (docs/ui.md, "A failure in the shared
 * pages"). Of another chat that asks, the name is one line, the question two and what it is about one, each cut at its end: a
 * chat's title is as long as its first message, and stood over a third of a phone's screen. Something done is two lines and where
 * it is. A longer failure is said nowhere else, so it is read to its end inside the card. The buttons stay whole at its end.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { carry, handsOn, lift } from './support/fingers.ts'

const ROOMS = [
  { width: 360, height: 760 },
  { width: 1280, height: 800 },
  { width: 760, height: 360 },
] as const

/** The toast as it is drawn: its height, how many lines each part has, and what of its buttons is outside of it. */
async function shown(page: Page) {
  return page.evaluate(() => {
    const card = document.querySelector<HTMLElement>('.lx-toast')
    if (card === null) throw new Error('no toast')
    const box = card.getBoundingClientRect()
    const lines = (name: string) => {
      const part = card.querySelector<HTMLElement>(name)
      if (part === null) return 0
      return Math.round(part.clientHeight / Number.parseFloat(getComputedStyle(part).lineHeight))
    }
    const outside = Array.from(card.querySelectorAll('button')).filter((button) => {
      const at = button.getBoundingClientRect()
      return (
        at.left < box.left || at.right > box.right || at.top < box.top || at.bottom > box.bottom
      )
    })
    return {
      height: box.height,
      name: lines('.lx-toast-text'),
      question: lines('.lx-toast-detail'),
      about: lines('.lx-toast-glance'),
      buttons: card.querySelectorAll('button').length,
      outside: outside.map((button) => button.textContent || button.getAttribute('aria-label')),
      sideways: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
}

async function open(page: Page, toast: string): Promise<void> {
  await page.goto(`/?toast=${toast}&appearance=dark`)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await expect(page.locator('.lx-toast')).toBeVisible()
}

for (const viewport of ROOMS)
  test.describe(`in a window of ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport })

    for (const toast of ['asks-long', 'asks-unbroken'])
      test(`another chat that asks is four lines at most: ${toast}`, async ({ page }) => {
        await open(page, toast)
        const now = await shown(page)
        expect(now).toMatchObject({ name: 1, question: 2, about: 1, buttons: 2 })
        expect(now.outside).toEqual([])
        expect(now.sideways).toBeLessThanOrEqual(0)
        expect(now.height).toBeLessThan(120)
      })

    test('something done is two lines and where it is, however long its name', async ({ page }) => {
      await open(page, 'done-long')
      const now = await shown(page)
      expect(now).toMatchObject({ name: 2, buttons: 2, outside: [] })
      expect(now.question).toBeLessThanOrEqual(2)
      expect(now.height).toBeLessThan(120)
    })

    test('a long failure is read to its end inside the card', async ({ page }) => {
      await open(page, 'failed-long')
      const now = await shown(page)
      expect(now.outside).toEqual([])
      expect(now.height).toBeLessThan(viewport.height * 0.5)
      const words = page.locator('.lx-toast-body')
      await expect(words).toHaveAttribute('data-fade-end', '')
      await words.hover()
      await page.mouse.wheel(0, 2000)
      await expect(words).not.toHaveAttribute('data-fade-end', '')
      await expect(words).toHaveAttribute('data-fade-start', '')
    })

    test('a short one is as small as its words, with nothing to scroll', async ({ page }) => {
      await open(page, 'failed')
      expect((await shown(page)).height).toBeLessThan(64)
      const words = page.locator('.lx-toast-body')
      await expect(words).not.toHaveAttribute('data-fade-end', '')
      await expect(words).not.toHaveAttribute('data-fade-start', '')
    })
  })

test.describe('under a finger', () => {
  test.use({ viewport: { width: 360, height: 760 }, hasTouch: true, isMobile: true })

  test('a long failure scrolls up and down, and is thrown away sideways', async ({ page }) => {
    await open(page, 'failed-long')
    const words = page.locator('.lx-toast-body')
    const box = await words.boundingBox()
    if (box === null) throw new Error('no words')
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    const hands = await handsOn(page)
    await carry(hands, [[x, y + 50]], [[x, y - 60]])
    await lift(hands)
    await expect(words).toHaveAttribute('data-fade-start', '')
    await page.waitForTimeout(400)
    // Read further, and still there where it was.
    expect(
      await page.locator('.lx-toast-swipe').evaluate((node) => node.style.opacity || '1'),
    ).toBe('1')
    const id = await page.locator('.lx-toast').evaluateHandle((node) => node)
    await carry(hands, [[x - 60, y]], [[x + 120, y]])
    await lift(hands)
    await expect.poll(async () => id.evaluate((node) => node.isConnected)).toBe(false)
  })
})
