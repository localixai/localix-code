/**
 * Settings' rows line up (owner 2026-12-17, Settings › Appearance and Plan Usage on a phone:
 * "everything is uneven"). On a phone's width and a desktop's: what stands at a row's end ends on
 * the column's edge, a value never stands in from it, and in a wide window at the row's middle; a
 * row's second line keeps the hint's gap
 * under its name and whole-pixel lines (the terminal's sample too). On a phone (docs/ui.md, "A
 * phone's type"): a value at a row's end is one look, the choice's (the Second role, no frame),
 * the stepper's number too; and a plan's row is the settings row's size, its share never larger
 * than its name. A row a finger holds there dims, with no fill
 * under it; a mouse's takes one veil, on the ground that reaches past its words.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/** Settings opened at one of its places, by its name in the list. */
const at = (place: string) =>
  `/?window=no-project&appearance=dark&press=Settings&press=${encodeURIComponent(place)}`

const PAGES = {
  'Localix Account': at('Localix Account'),
  Computers: '/?window=computers&appearance=dark&press=Settings&press=Computers',
  'A computer':
    '/?window=this-on&appearance=dark&press=Settings&press=Computers&press=StudioIn%20use',
  Agents: at('Agents'),
  'Plan Usage':
    '/?window=no-project&story=usage-warning&appearance=dark&press=Settings&press=Plan%20Usage',
  General: at('General'),
  Appearance: at('Appearance'),
  Terminal: at('Terminal'),
  Keyboard: at('Keyboard'),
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

/** In a wide window: what stands at a row's end off the row's middle. */
async function offMiddle(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    return Array.from(
      document.querySelectorAll('.lx-settings-rows > .lx-setting > :not(.lx-setting-name)'),
    ).flatMap((part) => {
      const row = part.parentElement
      const [box, whole] = [part.getBoundingClientRect(), row?.getBoundingClientRect()]
      const off = whole ? (box.top + box.bottom - whole.top - whole.bottom) / 2 : 0
      return Math.abs(off) > 1
        ? [`${row?.textContent}: ${part.getAttribute('class')} ${off.toFixed(1)}px off the middle`]
        : []
    })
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
      faults.push(...(await (width < 640 ? phoneFaults(page) : offMiddle(page))))
      expect(faults).toEqual([])
    })

const CLEAR = 'rgba(0, 0, 0, 0)'

/** The rows of Settings that lead somewhere: its list of places, and a page's own rows. */
const LEADING = {
  'a place': ['/?window=no-project&appearance=dark&press=Settings', '.lx-settings-place'],
  'a computer': [
    '/?window=computers&appearance=dark&press=Settings&press=Computers',
    '.lx-settings-rows > button.lx-setting',
  ],
} as const

for (const [kind, [url, selector]] of Object.entries(LEADING))
  test(`${kind} held by a finger dims, with no fill under it`, async ({ page }) => {
    await open(page, 390, url)
    const row = page.locator(selector).first()
    await row.hover()
    await page.mouse.down()
    const held = await row.evaluate((node) => {
      const { opacity, backgroundColor } = getComputedStyle(node)
      const ground = getComputedStyle(node, '::before').backgroundColor
      return { dimmed: Number(opacity) < 1, fills: [backgroundColor, ground] }
    })
    expect(held.dimmed).toBe(true)
    expect(held.fills).toEqual([CLEAR, CLEAR])
  })

for (const held of [false, true])
  test(`a settings row ${held ? 'held' : 'pointed at'} by a mouse is one shape, not a box in a box`, async ({
    page,
  }) => {
    await open(
      page,
      1024,
      '/?window=this-on&appearance=dark&press=Settings&press=Computers&press=StudioIn%20use',
    )
    const row = page.locator('.lx-settings-rows > button.lx-setting').first()
    await row.hover()
    if (held) await page.mouse.down()
    const [box, ground] = await row.evaluate((node) => [
      getComputedStyle(node).backgroundColor,
      getComputedStyle(node, '::before').backgroundColor,
    ])
    expect(box).toBe(CLEAR)
    expect(ground).not.toBe(CLEAR)
  })

for (const state of ['this-signed-out', 'this-signing-in'])
  for (const width of [390, 750, 1024])
    test(`a switch that needs the account is a row as any other, ${state} at ${width} px`, async ({
      page,
    }) => {
      const own = `/?window=${state}&appearance=dark&press=Settings&press=Computers`
      await open(page, width, `${own}&press=StudioIn%20use`)
      const rows = await page
        .locator(':is(.lx-setting, .lx-settings-row):visible')
        .evaluateAll((all) =>
          all.map((row) => {
            const name = '.lx-setting-line, .lx-setting-name, .lx-settings-row-label'
            const words = row.querySelector(name) ?? row
            // The letters, not their box: a name laid out by its row has none (`display: contents`).
            const letters = document.createRange()
            letters.selectNodeContents(words)
            const hint = row.querySelector('.lx-setting-detail')
            return {
              start: Math.round(letters.getBoundingClientRect().left),
              size: getComputedStyle(words).fontSize,
              cut: hint !== null && hint.scrollWidth > hint.clientWidth,
            }
          }),
        )
      expect(rows.length).toBeGreaterThan(1)
      expect(rows.filter((row) => row.cut)).toEqual([])
      expect(new Set(rows.map((row) => row.start)).size).toBe(1)
      expect(new Set(rows.map((row) => row.size)).size).toBe(1)
      const why = page.locator('.lx-needs-account-why')
      const start = await why.evaluate((line) => Math.round(line.getBoundingClientRect().left))
      expect(start).toBe(rows[0]?.start)
    })
