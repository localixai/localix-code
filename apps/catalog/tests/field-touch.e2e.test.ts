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
