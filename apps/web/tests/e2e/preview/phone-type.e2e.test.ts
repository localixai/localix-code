/**
 * A phone's type, one role one look (docs/ui.md, "A phone's type"): walks the phone's screens
 * (the chat, the drawer's tabs, the composer's menu, the model sheet, Settings and its sections)
 * and holds every word to the table: its size is one of the roles' sizes, and a class is drawn at
 * one size and weight on every screen it shows on. Code, glyphs drawn as letters and words only
 * for assistive tools are not words of the page.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 })

/** The roles' sizes: meta 12, section and second 14, row, tab and field 16, place 17, project 20,
 *  a first screen's title 28. */
const SIZES = new Set(['12px', '14px', '16px', '17px', '20px', '28px'])
/** Not words of the page: a glyph's letter, a word for assistive tools alone. */
const NOT_WORDS = /^(lx-(harness-icon|sr|acct-pic)|sr-only)$/

interface Word {
  readonly role: string
  readonly size: string
  readonly weight: string
  readonly text: string
}

/** Every visible word on the screen, by its role: the first class of its nearest element that has
 *  one, with that element's size attribute where it has one (a step drawn at a size of its own). */
async function words(page: Page): Promise<Word[]> {
  return page.evaluate((sized) => {
    const foot = innerHeight
    /** A word on screen, in the page's own face (code is not a role). */
    const shown = (at: Element, style: CSSStyleDeclaration) => {
      const box = at.getBoundingClientRect()
      const seen = box.width > 0 && box.bottom > 0 && box.top < foot
      return seen && style.visibility !== 'hidden' && Number(style.opacity) !== 0
    }
    const roleOf = (at: Element) => {
      for (let el: Element | null = at; el !== null; el = el.parentElement) {
        const name = el.classList[0]
        if (name === undefined) continue
        const size = el.getAttribute(sized)
        return size === null ? name : `${name}[${size}]`
      }
      return ''
    }
    const out: { role: string; size: string; weight: string; text: string }[] = []
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
      const text = node.textContent?.trim() ?? ''
      const at = node.parentElement
      if (text === '' || at === null) continue
      const style = getComputedStyle(at)
      if (!shown(at, style) || /mono/i.test(style.fontFamily)) continue
      out.push({ role: roleOf(at), size: style.fontSize, weight: style.fontWeight, text })
    }
    return out.map((word) => ({ ...word, text: word.text.slice(0, 24) }))
  }, 'data-size')
}

const settle = (page: Page) => page.waitForTimeout(500)

async function home(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
}

async function drawer(page: Page) {
  await page.getByRole('button', { name: 'Show the sidebar' }).click()
  await settle(page)
}

async function settings(page: Page, section?: string) {
  await home(page)
  await drawer(page)
  await page.locator('.lx-nav-capsule button[aria-label="Settings"]').click({ force: true })
  await settle(page)
  if (section !== undefined) {
    await page.locator(`.lx-settings button:has-text("${section}")`).first().click()
    await settle(page)
  }
}

const SCREENS: ReadonlyArray<readonly [string, (page: Page) => Promise<void>]> = [
  ['chat', home],
  ['chats', async (page) => (await home(page), await drawer(page))],
  ...(['Files', 'Git'] as const).map(
    (tab) =>
      [
        tab,
        async (page: Page) => {
          await home(page)
          await drawer(page)
          await page.getByRole('tab', { name: tab }).click()
          await settle(page)
        },
      ] as const,
  ),
  [
    'the composer’s menu',
    async (page) => {
      await home(page)
      await page.getByRole('button', { name: 'Add to the message', exact: true }).click()
      await settle(page)
    },
  ],
  [
    'the model sheet',
    async (page) => {
      await home(page)
      await page.locator('.lx-model-trigger').first().tap()
      await settle(page)
    },
  ],
  ['Settings', (page) => settings(page)],
  ...['General', 'Appearance', 'Computers', 'Agents'].map(
    (section) => [section, (page: Page) => settings(page, section)] as const,
  ),
]

test('every word on a phone is a role of the table, drawn alike on every screen', async ({
  page,
}) => {
  test.setTimeout(120000)
  const looks = new Map<string, Map<string, string>>()
  const outside: string[] = []
  for (const [screen, open] of SCREENS) {
    await open(page)
    for (const word of await words(page)) {
      if (NOT_WORDS.test(word.role)) continue
      if (!SIZES.has(word.size)) outside.push(`${screen}: ${word.role} ${word.size} “${word.text}”`)
      const look = `${word.size}/${word.weight}`
      const seen = looks.get(word.role) ?? new Map<string, string>()
      if (!seen.has(look)) seen.set(look, `${screen}: “${word.text}”`)
      looks.set(word.role, seen)
    }
  }
  const twoWays = [...looks]
    .filter(([, seen]) => seen.size > 1)
    .map(
      ([role, seen]) => `${role}: ${[...seen].map(([look, at]) => `${look} (${at})`).join(', ')}`,
    )
  expect(outside, 'sizes outside the roles').toEqual([])
  expect(twoWays, 'a class drawn two ways').toEqual([])
})
