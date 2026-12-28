/**
 * The wide window under a finger keeps clear of what a screen has at its edges: a notch and the
 * home bar on a phone held on its side or unfolded, each once and no more, and in a browser that
 * lays its keyboard over the page (it tells the page how much is left), a dialog's field and acts.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { settled } from './support/fingers.ts'

test.use({ hasTouch: true, isMobile: true })

interface Edges {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

const ON_ITS_SIDE = {
  screen: { width: 844, height: 390 },
  edges: { top: 0, bottom: 21, left: 47, right: 47 },
}
const UNFOLDED = {
  screen: { width: 750, height: 832 },
  edges: { top: 28, bottom: 24, left: 0, right: 0 },
}

async function open(page: Page, url: string, screen: { width: number; height: number }) {
  await page.setViewportSize(screen)
  await page.goto(`${url}&appearance=dark`)
  await page.locator('html[data-pressed], .lx-dialog').first().waitFor({ state: 'attached' })
  await settled(page)
}

/** How far each side of the parts `selector` names stands inside the screen, the least of them. */
const inside = (page: Page, selector: string): Promise<Edges> =>
  page.locator(selector).evaluateAll((parts) => {
    const boxes = parts
      .filter((part) => part.checkVisibility())
      .map((p) => p.getBoundingClientRect())
    const least = (of: (box: DOMRect) => number) => Math.round(Math.min(...boxes.map(of)))
    return {
      top: least((box) => box.top),
      bottom: least((box) => innerHeight - box.bottom),
      left: least((box) => box.left),
      right: least((box) => innerWidth - box.right),
    }
  })

for (const [held, { screen, edges }] of Object.entries({
  'on its side': ON_ITS_SIDE,
  unfolded: UNFOLDED,
}))
  for (const side of ['beside the panes', 'shut'])
    test(`a phone ${held} has nothing under its edges, the side ${side}`, async ({ page }) => {
      const hand = await page.context().newCDPSession(page)
      await hand.send('Emulation.setSafeAreaInsetsOverride', { insets: edges })
      const shut = side === 'shut' ? '&press=Hide%20the%20sidebar' : ''
      await open(page, `/?window=chat&story=long${shut}`, screen)
      const composer = await inside(page, '.lx-composer')
      const rail = await inside(page, '.lx-side-foot, .lx-shut-foot')
      const bar = await inside(page, '#bar button')
      expect(bar.top).toBeGreaterThanOrEqual(edges.top)
      expect(composer.right).toBeGreaterThanOrEqual(edges.right)
      expect(rail.left).toBeGreaterThanOrEqual(edges.left)
      for (const foot of [composer.bottom, rail.bottom]) {
        expect(foot).toBeGreaterThanOrEqual(edges.bottom)
        // Once: the part's own space over the home bar, never the bar's height again.
        expect(foot).toBeLessThan(edges.bottom + 16)
      }
    })

test('the composer stands into the home bar’s space only as far as the host gives it', async ({
  page,
}) => {
  const bar = 34
  const hand = await page.context().newCDPSession(page)
  await hand.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: bar } })
  await open(page, '/?window=chat&story=long', { width: 402, height: 812 })
  const kept = await inside(page, '.lx-composer')
  expect(kept.bottom).toBeGreaterThanOrEqual(bar)
  await page.evaluate(() => document.documentElement.style.setProperty('--lx-home-give', '20px'))
  const given = await inside(page, '.lx-composer')
  expect(given.bottom).toBe(kept.bottom - 20)
})

for (const url of ['/?dialog=rename', '/?dialog=allow'])
  test(`a dialog stands over a keyboard laid over the page, ${url}`, async ({ page }) => {
    await open(page, url, UNFOLDED.screen)
    const left = 500
    // What the page's host tells as the keyboard comes (`tauri-ground.ts`).
    await page.evaluate((seen) => {
      const root = document.documentElement
      root.style.setProperty('--viewport-height', `${seen}px`)
      root.style.setProperty('--keyboard-height', `${innerHeight - seen}px`)
      root.toggleAttribute('data-keyboard', true)
    }, left)
    await settled(page)
    const foot = await inside(page, '.lx-dialog-card :is(button, input)')
    expect(foot.bottom).toBeGreaterThanOrEqual(UNFOLDED.screen.height - left)
    expect(foot.top).toBeGreaterThanOrEqual(0)
  })
