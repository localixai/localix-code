/**
 * The type the owner found raw (TERM-150 round 6, `docs/ui.md` "A phone's type"): on a phone a
 * row's 16 sits on a 22 line and every second line's 14 on a 20, a section's name is in the text's
 * ink, figures that change are tabular, and the chat's running text is 16 on 24, the person's and
 * the agent's alike. The three inks step 92, 64 and 50 in the dark, and each keeps 4.5 to 1 as
 * words on every ground it is read on (the page, a menu's raised ground, a chosen row), dark and light, and with
 * more contrast asked.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const APPEARANCE = '/?window=no-project&press=Settings&press=Appearance'
const PLAN = '/?window=no-project&story=usage-warning&press=Settings&press=Plan%20Usage'

async function open(page: Page, url: string, scheme: 'dark' | 'light' = 'dark'): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${url}&appearance=${scheme}`)
  if (url.includes('press='))
    await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  else await page.locator('#root > *').first().waitFor()
}

/** Each element's size, line, ink and figures, by selector. */
async function styles(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node)
      return {
        text: node.textContent?.slice(0, 20) ?? '',
        size: style.fontSize,
        line: style.lineHeight,
        color: style.color,
        figures: style.fontVariantNumeric,
      }
    }),
  )
}

test('a phone’s rows, second lines and section names keep their roles', async ({ page }) => {
  await open(page, APPEARANCE)
  for (const one of await styles(page, '.lx-settings-row-label'))
    expect([one.text, one.size, one.line]).toEqual([one.text, '16px', '22px'])
  for (const one of await styles(page, '.lx-settings-row-hint, .lx-prefs-lead'))
    expect([one.text, one.size, one.line]).toEqual([one.text, '14px', '20px'])
  await open(page, PLAN)
  const text = await page.evaluate(() => {
    const probe = document.createElement('span')
    probe.style.color = 'var(--lx-fg)'
    document.body.append(probe)
    return getComputedStyle(probe).color
  })
  for (const one of await styles(page, '.lx-settings-section-title'))
    expect([one.text, one.color]).toEqual([one.text, text])
  for (const one of await styles(page, '.lx-quota-share, .lx-quota .lx-setting-detail'))
    expect([one.text, one.figures]).toEqual([one.text, 'tabular-nums'])
})

test('the chat’s running text is 16 on 24 on a phone, the person’s and the agent’s', async ({
  page,
}) => {
  await open(page, '/?story=long')
  const prose = await styles(page, '.lx-user-text, .lx-markdown p')
  expect(prose.length).toBeGreaterThan(1)
  for (const one of prose)
    expect([one.text, one.size, one.line]).toEqual([one.text, '16px', '24px'])
})

/** Each ink's contrast as words on each ground it is read on, and the inks' own alphas. */
async function contrasts(page: Page): Promise<Record<string, number>> {
  const read = await page.evaluate(() =>
    ['--lx-ground', '--lx-raised', '--lx-veil-2'].flatMap((ground) =>
      ['--lx-fg', '--lx-fg-soft', '--lx-fg-faint'].map((ink) => {
        const node = document.createElement('span')
        node.style.setProperty('color', `var(${ink})`)
        node.style.setProperty('background-color', `var(${ground})`)
        document.body.append(node)
        const style = getComputedStyle(node)
        const said = { ink, ground, color: style.color, under: style.backgroundColor }
        node.remove()
        return said
      }),
    ),
  )
  const out: Record<string, number> = {}
  for (const { ink, ground, color, under } of read) {
    const [r, g, b, a] = channels(color)
    // A chosen row's fill is a veil: what is seen under the words is the page through it.
    const [vr, vg, vb, va] = channels(under)
    const base = channels(read[0]?.under ?? '')
    const [gr, gg, gb] = [
      vr * va + base[0] * (1 - va),
      vg * va + base[1] * (1 - va),
      vb * va + base[2] * (1 - va),
    ]
    const seen = [r * a + gr * (1 - a), g * a + gg * (1 - a), b * a + gb * (1 - a)] as const
    const [hi, lo] = [luminance(seen), luminance([gr, gg, gb])].toSorted((x, y) => y - x)
    out[`${ink} on ${ground}`] = Math.round((((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)) * 100) / 100
    out[`${ink} alpha`] = Math.round(a * 100) / 100
  }
  return out
}

/** A computed colour's red, green and blue from 0 to 1, and its alpha. */
function channels(said: string): readonly [number, number, number, number] {
  const [r = 0, g = 0, b = 0, a = 1] = (said.replace(/^color\(srgb /, '').match(/[\d.]+/g) ?? [])
    .map(Number)
    .map((n, i) => (i < 3 && said.startsWith('rgb') ? n / 255 : n))
  return [r, g, b, a]
}

/** WCAG's relative luminance of a colour in sRGB. */
function luminance(rgb: readonly number[]): number {
  const weights = [0.2126, 0.7152, 0.0722]
  return rgb
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * (weights[i] ?? 0), 0)
}

for (const scheme of ['dark', 'light'] as const)
  for (const more of [false, true])
    test(`every ink keeps 4.5 to 1 on its grounds, ${scheme}${more ? ', more contrast' : ''}`, async ({
      page,
    }) => {
      if (more) await page.emulateMedia({ contrast: 'more' })
      await open(page, APPEARANCE, scheme)
      const said = await contrasts(page)
      const low = Object.entries(said).filter(([key, ratio]) => key.includes(' on ') && ratio < 4.5)
      expect(low).toEqual([])
      if (scheme === 'dark' && !more)
        expect([
          said['--lx-fg alpha'],
          said['--lx-fg-soft alpha'],
          said['--lx-fg-faint alpha'],
        ]).toEqual([0.92, 0.64, 0.5])
    })
