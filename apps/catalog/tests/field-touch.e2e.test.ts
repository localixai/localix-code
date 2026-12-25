/**
 * Every field under a finger, on every frame the catalogue shows: a finger's height, words that do
 * not zoom the page, a soft corner. A rule read before the frame it changes loses to it in
 * silence, so the fields are measured as they are drawn.
 */
import { expect, test } from '@playwright/test'

import { frames } from './support/entries.ts'
import { settled } from './support/fingers.ts'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

const PARTS = 4

for (let part = 0; part < PARTS; part += 1)
  test(`a field is a finger's, part ${part + 1}`, async ({ page }) => {
    test.setTimeout(120_000)
    const all = (await frames(page)).filter((_, at) => at % PARTS === part)
    const wrong: string[] = []
    let measured = 0
    for (const frame of all) {
      await page.goto(`/${frame.src}&appearance=dark`)
      const drawn = /[?&](story|window)=/.test(frame.src)
        ? 'html[data-pressed]'
        : '#root > *, [role="dialog"], [role="alertdialog"]'
      // A frame that presses what only a pointer shows is never drawn under a finger.
      const there = await page
        .locator(drawn)
        .first()
        .waitFor({ state: 'attached', timeout: 3000 })
        .then(() => true)
        .catch(() => false)
      if (!there) continue
      await settled(page)
      const small = await page
        .locator('input.lx-input, .lx-search, .lx-model-search')
        .evaluateAll((fields) =>
          fields.flatMap((field) => {
            if (!(field instanceof HTMLElement) || field.offsetHeight === 0) return []
            const words = field instanceof HTMLInputElement ? field : field.querySelector('input')
            const size = Number.parseFloat(getComputedStyle(words ?? field).fontSize)
            const corner = Number.parseFloat(getComputedStyle(field).borderRadius)
            return field.offsetHeight >= 44 && size >= 16 && corner >= 12
              ? []
              : [`${field.className} ${field.offsetHeight} tall, ${size}, corner ${corner}`]
          }),
        )
      measured += 1
      wrong.push(...small.map((each) => `${frame.src}: ${each}`))
    }
    expect(wrong).toEqual([])
    expect(measured).toBeGreaterThan(all.length / 2)
  })

const ROUND = '999px'

/** What a finger's rule gives that a plain rule of the same weight may take back, by where it is
 *  drawn: the sessions' search, the palette's field, the fold that adds an agent by its command. */
const TOUCHED = {
  '.lx-work-search': {
    url: '/?window=this-on&appearance=dark',
    look: { borderTopLeftRadius: ROUND, paddingLeft: '16px', columnGap: '8px' },
  },
  '.lx-palette-field': {
    url: '/?window=this-on&appearance=dark&press=Search',
    look: { height: '44px', paddingLeft: '12px' },
  },
  '.lx-agents-more': {
    url: '/?window=no-project&story=agents-registry-long&appearance=dark&press=Settings&press=Agents&press=Add%20an%20Agent',
    look: { marginTop: '0px', marginBottom: '0px', color: 'text' },
  },
} as const

for (const [part, { url, look }] of Object.entries(TOUCHED))
  test(`${part} has a finger's look under a finger`, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 })
    await page.goto(url)
    await page.locator('html[data-pressed]').waitFor({ state: 'attached', timeout: 15_000 })
    const drawn = await page
      .locator(part)
      .first()
      .evaluate((node, names) => {
        const style = getComputedStyle(node) as unknown as Record<string, string>
        const text = getComputedStyle(document.querySelector('.lx-app, .lx-ground') ?? node).color
        return Object.fromEntries(
          names.map((name) => [
            name,
            name === 'color' && style[name] === text ? 'text' : style[name],
          ]),
        )
      }, Object.keys(look))
    expect(drawn).toEqual(look)
  })

test('Send reaches a finger’s 44 round its circle', async ({ page }) => {
  await page.goto('/?window=chat&story=long&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached', timeout: 15_000 })
  await settled(page)
  const missed = await page.locator('.lx-send').evaluate((send) => {
    const box = send.getBoundingClientRect()
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
    const points = { left: [x - 20, y], right: [x + 20, y], over: [x, y - 20], under: [x, y + 20] }
    return Object.entries(points).flatMap(([side, [at = 0, down = 0]]) =>
      send.contains(document.elementFromPoint(at, down)) ? [] : [side],
    )
  })
  expect(missed).toEqual([])
})
