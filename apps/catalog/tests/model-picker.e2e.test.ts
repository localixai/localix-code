/**
 * The model picker as a person goes through it, on a desk and under a finger: its agents, a search
 * that finds nothing, an agent that is not installed, Add Agent and an option's own page. It keeps
 * one height all the way, so nothing jumps under the pointer, and its words start on one edge.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/** The first words of each part that starts a line in the picker. */
const WORDS = [
  '.lx-model-fresh',
  '.lx-model-group > span:first-child',
  '.lx-model-name',
  '.lx-model-empty',
  '.lx-model-pane-head',
  '.lx-model-pane-say',
  '.lx-model-pane-manage',
  '.lx-agents-head',
  '.lx-model-options .lx-setting-name',
  '.lx-option-back',
]

/** How tall the picker is, and how far each part's words start from its column's left edge. */
const measure = async (page: Page) =>
  page.evaluate((words) => {
    const panel = document.querySelector('.lx-model-panel')
    if (panel === null) return { height: 0, edges: [] }
    const edges = words.flatMap((part) => {
      const node = panel.querySelector(part)
      if (node === null) return []
      const column = node.closest('.lx-model-main') ?? panel
      const said = document.createRange()
      said.selectNodeContents(node)
      return [Math.round(said.getBoundingClientRect().left - column.getBoundingClientRect().left)]
    })
    return { height: Math.round(panel.getBoundingClientRect().height), edges }
  }, WORDS)

const ROOMS = {
  desk: { viewport: { width: 1280, height: 860 }, hasTouch: false, isMobile: false },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
} as const

for (const [room, how] of Object.entries(ROOMS))
  test(`the picker keeps its height and one edge, ${room}`, async ({ browser }) => {
    const context = await browser.newContext({ ...how, reducedMotion: 'reduce' })
    const page = await context.newPage()
    await page.goto('/?window=chat&story=long&appearance=dark')
    await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
    await page.locator('.lx-composer button[aria-label^="Model:"]').click()
    const search = page.getByRole('combobox').first()
    const tab = async (name: RegExp) => page.getByRole('tab', { name }).click()
    const steps: Readonly<Record<string, () => Promise<unknown>>> = {
      open: async () => search.waitFor(),
      'many providers': async () => tab(/Localix CLI/),
      'not installed': async () => tab(/Antigravity/),
      'add agent': async () => tab(/Add Agent/),
      favourites: async () => tab(/Favourites/),
      'nothing found': async () => search.fill('zzzz'),
      cleared: async () => search.fill(''),
      effort: async () => page.locator('.lx-model-options').getByText('Effort').click(),
    }
    const heights = new Set<number>()
    const edges = new Set<number>()
    for (const step of Object.values(steps)) {
      await step()
      const seen = await measure(page)
      heights.add(seen.height)
      for (const edge of seen.edges) edges.add(edge)
    }
    expect([...heights]).toHaveLength(1)
    expect([...edges]).toHaveLength(1)
    await context.close()
  })
