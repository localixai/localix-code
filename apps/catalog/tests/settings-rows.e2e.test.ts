/**
 * Settings' rows line up (owner 2026-12-17, Settings › Appearance and Plan Usage on a phone:
 * "everything is uneven"). On a phone's width and a desktop's: what stands at a row's end ends on
 * the column's edge, a value never stands in from it; a row's second line keeps the hint's gap
 * under its name and whole-pixel lines (the terminal's sample too). On a phone (docs/ui.md, "A
 * phone's type"): a value at a row's end is one look, the choice's (the Second role, no frame),
 * the stepper's number too; and a plan's row is the settings row's size, its share never larger
 * than its name.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const PAGES = {
  Appearance: '/?window=no-project&appearance=dark&press=Settings&press=Appearance',
  'Plan Usage':
    '/?window=no-project&story=usage-warning&appearance=dark&press=Settings&press=Plan%20Usage',
} as const

async function open(page: Page, width: number, url: string): Promise<void> {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(url)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached', timeout: 15_000 })
  await page.evaluate(async () => document.fonts.ready)
}

/** Each row whose end stands in from the column's edge: its rightmost part a person sees. */
async function shortEnds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const rows = document.querySelectorAll<HTMLElement>(
      '.lx-settings-row:has(> .lx-settings-row-control > *), .lx-settings-rows > .lx-setting',
    )
    return Array.from(rows).flatMap((row) => {
      const end = row.getBoundingClientRect().right
      const ends = Array.from(row.querySelectorAll('*'))
        // What is drawn and seen: a leaf (words, a glyph) or a framed or filled part (a meter's
        // track, a picture), never a box that only holds, nor the row's own words.
        .filter((part) => {
          const style = getComputedStyle(part)
          const drawn =
            part.childElementCount === 0 ||
            Number.parseFloat(style.borderRightWidth) > 0 ||
            !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor)
          const seen =
            style.visibility !== 'hidden' &&
            Number(style.opacity) > 0 &&
            part.getBoundingClientRect().width > 0
          return drawn && seen && !part.closest('.lx-settings-row-text, .lx-setting-name')
        })
        .map((part) => part.getBoundingClientRect().right)
      const last = Math.max(...ends)
      const name = row.querySelector('.lx-settings-row-label, .lx-setting-name')?.textContent
      return ends.length > 0 && end - last > 1
        ? [`${name}: ends ${Math.round(end - last)}px in`]
        : []
    })
  })
}

/** Lines that are no whole pixel, and second lines whose gap under the name differs. */
async function unevenLines(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const gaps = new Set<number>()
    for (const row of document.querySelectorAll('.lx-settings-row-text')) {
      const [name, hint] = Array.from(row.children)
      if (!name || !hint) continue
      const first = hint.firstElementChild ?? hint
      gaps.add(Math.round(first.getBoundingClientRect().top - name.getBoundingClientRect().bottom))
      for (const part of [hint, ...Array.from(hint.querySelectorAll('*'))]) {
        const line = Number.parseFloat(getComputedStyle(part).lineHeight)
        if (Math.abs(line - Math.round(line)) > 0.01)
          out.push(`${hint.textContent}: line ${line}px`)
      }
    }
    if (gaps.size > 1) out.push(`second lines ${[...gaps].join(', ')}px under their names`)
    return out
  })
}

/** On a phone: values at a row's end drawn two ways, and a plan's figures out of the roles. */
async function phoneFaults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = []
    const root = getComputedStyle(document.documentElement)
    const role = (name: string) => root.getPropertyValue(`--lx-type-${name}`).trim()
    for (const stepper of document.querySelectorAll<HTMLElement>('.lx-settings-row .lx-stepper')) {
      const style = getComputedStyle(stepper)
      if (Number.parseFloat(style.borderTopWidth) > 0) out.push('the stepper is framed')
      const value = stepper.querySelector(':scope > span')
      if (value && getComputedStyle(value).fontSize !== role('second'))
        out.push(`the stepper's value is ${getComputedStyle(value).fontSize}`)
    }
    for (const row of document.querySelectorAll<HTMLElement>('.lx-settings-rows > .lx-setting')) {
      const name = row.querySelector('.lx-setting-line, .lx-setting-name')
      if (name && getComputedStyle(name).fontSize !== role('row'))
        out.push(`${name.textContent}: name ${getComputedStyle(name).fontSize}`)
      const share = row.querySelector('.lx-quota-share')
      if (share && getComputedStyle(share).fontSize !== role('second'))
        out.push(`${name?.textContent}: share ${getComputedStyle(share).fontSize}`)
    }
    return out
  })
}

for (const [place, url] of Object.entries(PAGES))
  for (const width of [390, 1024])
    test(`${place}'s rows line up at ${width} px`, async ({ page }) => {
      await open(page, width, url)
      const faults = [...(await shortEnds(page)), ...(await unevenLines(page))]
      if (width < 640) faults.push(...(await phoneFaults(page)))
      expect(faults).toEqual([])
    })
