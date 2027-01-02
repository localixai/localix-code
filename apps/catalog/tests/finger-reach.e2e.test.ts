/**
 * What the wide window alone has, met by a finger (a phone unfolded, a tablet): the title bar's
 * steps, the tabs, Settings' Back, list and crumbs, a page's bar, the board's field, the picker's
 * column of agents. They were made for a mouse, and a phone's layout has others in their place, so
 * each is held here to a finger's 44 round its middle (`docs/ui.md`, "Under a finger"). And what
 * shows only when pointed at is seen by a finger, or takes no tap.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { settled } from './support/fingers.ts'

test.use({ viewport: { width: 750, height: 832 }, hasTouch: true, isMobile: true })

const CHAT = '/?window=chat&story=long'
const COMPUTER = '/?window=computers&press=Settings&press=Computers&press=Build%20box'

/** Each part by where it is drawn. */
const PARTS = {
  'the title bar’s steps': { url: CHAT, part: '.lx-bar-step' },
  'the chat’s tab': { url: CHAT, part: '.lx-chat-tab > [role="tab"]' },
  'a document’s tab': {
    url: '/?window=chat&story=shop-done&changes',
    part: '.lx-doc-tab button',
  },
  'Settings’ Back': { url: COMPUTER, part: '.lx-side-back' },
  'Settings’ list': { url: COMPUTER, part: '.lx-settings-place' },
  // The list stands beside its section where the side has no room beside the panes.
  'Back to App over Settings’ list': {
    url: '/?window=chat&story=shop-done&changes&press=Settings',
    part: '.lx-settings-leave',
  },
  'a crumb over a page of Settings': { url: COMPUTER, part: 'button.lx-crumb' },
  'a fold in Settings': { url: COMPUTER, part: '.lx-settings-page .lx-fold-line' },
  'the picker’s agents': { url: `${CHAT}&press=Model:`, part: '.lx-model-side-row' },
  'a waiting message’s buttons': {
    url: '/?window=chat&story=queue',
    part: '.lx-queue-inner .lx-icon-button',
  },
  'the search’s kinds': { url: `${CHAT}&press=Search`, part: '.lx-segment' },
} as const

async function open(page: Page, url: string): Promise<void> {
  await page.goto(`${url}&appearance=dark`)
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await settled(page)
}

/** The parts a tap 20 over or under the middle does not press, by their words; one that is off is
 *  not asked. */
const missed = (page: Page, part: string) =>
  page.locator(part).evaluateAll((nodes) =>
    nodes.flatMap((node) => {
      if (!node.checkVisibility() || node.matches(':disabled')) return []
      node.scrollIntoView({ block: 'nearest' })
      const box = node.getBoundingClientRect()
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
      const reached = [y - 20, y, y + 20].every((at) =>
        node.contains(document.elementFromPoint(x, at)),
      )
      return reached ? [] : [node.getAttribute('aria-label') ?? node.textContent]
    }),
  )

for (const [name, { url, part }] of Object.entries(PARTS))
  test(`${name}: a finger's reach`, async ({ page }) => {
    await open(page, url)
    expect(await page.locator(part).count()).toBeGreaterThan(0)
    await expect.poll(() => missed(page, part)).toEqual([])
  })

/** Of the chips over the composer, those a tap 2 over their foot or 42 over it does not press: they
 *  reach up alone, the field under them being its own. */
const chipsMissed = (page: Page) =>
  page.locator('.lx-git-chip').evaluateAll((chips) =>
    chips.flatMap((chip) => {
      const box = chip.getBoundingClientRect()
      const x = box.left + box.width / 2
      const reached = [2, 42].every((up) =>
        chip.contains(document.elementFromPoint(x, box.bottom - up)),
      )
      return reached ? [] : [chip.textContent]
    }),
  )

for (const [layout, width] of Object.entries({ window: 750, phone: 390 }))
  test(`the chips over the composer: a finger's reach in a ${layout}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 832 })
    // Alone over the composer, then under a line with words and buttons of its own.
    for (const story of ['long', 'usage-warning']) {
      await open(page, `/?window=chat&story=${story}`)
      expect(await page.locator('.lx-git-chip').count(), story).toBeGreaterThan(1)
      expect(await chipsMissed(page), story).toEqual([])
    }
    const line = page.locator('.lx-alert > :is(button, a)')
    expect(await line.count()).toBeGreaterThan(0)
    const covered = await line.evaluateAll((acts) =>
      acts.flatMap((act) => {
        const box = act.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 2)
        return act.contains(hit) ? [] : [act.getAttribute('aria-label') ?? act.textContent]
      }),
    )
    expect(covered).toEqual([])
    // The room over the chips is the conversation's between them: only a chip, whose reach may be wider than itself, takes a tap there.
    const isRows = await page.locator('.lx-git-chips').evaluate((row) => {
      const [first, next] = [...row.children].map((chip) => chip.getBoundingClientRect())
      if (first === undefined || next === undefined) return null
      const at = document.elementFromPoint((first.right + next.left) / 2, first.bottom - 40)
      return at === row
    })
    expect(isRows).toBe(false)
  })

test('a page’s buttons part by a finger’s width, and give it up before the address does', async ({
  page,
}) => {
  await open(page, '/?page=loaded')
  // The pane a page has beside the open side, and beside a chat it is split with.
  const widths = async (pane: number) => {
    await page.locator('.lx-web-doc').evaluate((doc: HTMLElement, width) => {
      doc.style.width = `${width}px`
      doc.style.flex = 'none'
    }, pane)
    const buttons = await page
      .locator('.lx-web-bar .lx-icon-button')
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().width))
    const address = await page.locator('.lx-web-address').boundingBox()
    return { least: Math.min(...buttons), address: address?.width ?? 0 }
  }
  expect((await widths(450)).least).toBeGreaterThanOrEqual(40)
  const narrow = await widths(340)
  expect(narrow.least).toBeGreaterThanOrEqual(26)
  expect(narrow.address).toBeGreaterThanOrEqual(120)
})

test('the board’s field is a finger’s, its words whole', async ({ page }) => {
  await open(page, CHAT)
  await page.keyboard.press('Meta+Shift+B')
  const field = page.locator('.lx-board-new')
  await field.waitFor()
  expect((await field.boundingBox())?.height).toBeGreaterThanOrEqual(44)
  const cut = await field.evaluate((input: HTMLInputElement) => {
    input.value = input.placeholder
    return input.scrollWidth - input.clientWidth
  })
  expect(cut).toBe(0)
})

test('the bell’s dot stands on the bell, as under a mouse', async ({ page }) => {
  await open(page, CHAT)
  const bell = page.locator('.lx-window-action:is([data-alert], [data-working])')
  const off = await bell.evaluate((node) => {
    const dot = getComputedStyle(node, '::after')
    const [top, right] = [Number.parseFloat(dot.top), Number.parseFloat(dot.right)]
    return [node.clientHeight / 2 - top, node.clientWidth / 2 - right]
  })
  expect(off).toEqual([10, 10])
})

test('a code block’s actions are seen, and an answer’s unseen ones take no tap', async ({
  page,
}) => {
  await open(page, '/?window=chat&story=markdown')
  const code = page.locator('.lx-code-actions').first()
  expect(await code.evaluate((node) => getComputedStyle(node).opacity)).toBe('1')
  await open(page, '/?window=chat&story=long')
  const taken = await page.locator('.lx-agent-actions').evaluateAll((all) =>
    all.flatMap((acts) => {
      if (getComputedStyle(acts).opacity !== '0') return []
      acts.scrollIntoView({ block: 'center' })
      const box = acts.querySelector('button')?.getBoundingClientRect()
      if (box === undefined) return []
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return acts.contains(hit) ? [acts.textContent] : []
    }),
  )
  expect(taken).toEqual([])
})
