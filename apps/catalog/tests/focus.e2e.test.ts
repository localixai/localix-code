/**
 * The keyboard reaches every story's controls and shows where it is: pressing Tab moves the focus
 * forward through what a person can see, each stop showing that it has the focus and having a
 * name, and the focus never gets stuck on one control (TERM-119).
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

import { frames } from './support/entries.ts'
import type { Frame } from './support/entries.ts'
import { FOCUS_CHECKS } from './support/focus.ts'

/** What is wrong with the focus now, by each check in turn, or null. */
async function focusFault(page: Page): Promise<string | null> {
  for (const check of FOCUS_CHECKS) {
    const fault = await page.evaluate(check)
    if (fault !== null) return fault
  }
  return null
}

/** How many Tab presses each story is walked with: enough for a screen's controls. */
const STOPS = 30

/** The screens (the fixtures' stories), as the catalogue lists them. */
async function screens(page: Page): Promise<Frame[]> {
  return (await frames(page)).filter((frame) => frame.fit === 'widths')
}

test('every story is walked by Tab with a visible, named focus', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1024, height: 800 })
  const found: string[] = []
  for (const { label: name, src } of await screens(page)) {
    await page.goto(`/${src}&width=720&height=720`)
    // Drawn once it has pressed, pointed at and typed what it names (`frame.tsx`).
    await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
    let same = 0
    for (let stop = 0; stop < STOPS; stop += 1) {
      await page.keyboard.press('Tab')
      // Past the last control the focus leaves the page: the walk is over. The same element
      // three presses running is a trap, unless what it points at moved: a field that keeps the
      // keys and moves a mark among its rows (its active descendant, the part it marks focused),
      // as the model picker's search does between its list and its agents.
      const where = await page.evaluate(() => {
        const node = document.activeElement
        if (node === null || node === document.body) return 'out'
        const pointed = [
          node.getAttribute('aria-activedescendant') ?? '',
          document.querySelector('[data-focused]')?.textContent ?? '',
        ].join('|')
        const kept = window as unknown as { lastFocus?: Element; lastPointed?: string }
        const again = kept.lastFocus === node && kept.lastPointed === pointed
        kept.lastFocus = node
        kept.lastPointed = pointed
        return again ? 'again' : 'moved'
      })
      if (where === 'out') break
      same = where === 'again' ? same + 1 : 0
      if (same === 2) {
        found.push(`${name} stop ${stop + 1}: the focus is stuck`)
        break
      }
      const fault = await focusFault(page)
      if (fault !== null) found.push(`${name} stop ${stop + 1}: ${fault}`)
    }
  }
  expect(found).toEqual([])
})

test('a stop out of sight, without a ring or without a name is caught', async ({ page }) => {
  await page.goto('/?story=list&width=380&height=720')
  await page.locator('#root > *').first().waitFor()
  await page.addStyleTag({
    content:
      '.probe-ring:focus { outline: 2px solid red } .probe-flat:focus { outline: none; box-shadow: none }',
  })
  const focus = (html: string) =>
    page.evaluate((markup) => {
      document.querySelector('.probe')?.remove()
      document.getElementById('root')?.firstElementChild?.insertAdjacentHTML('beforeend', markup)
      document.querySelector<HTMLElement>('.probe button, button.probe')?.focus()
    }, html)
  await focus('<button class="probe probe-flat">Ringless</button>')
  expect(await focusFault(page)).toContain('no ring')
  await focus('<button class="probe probe-ring" style="width:40px;height:20px"></button>')
  expect(await focusFault(page)).toContain('no name')
  await focus(
    '<div class="probe" style="height:0;overflow:hidden"><button class="probe-ring">Hidden</button></div>',
  )
  expect(await focusFault(page)).toContain('out of sight')
  await focus('<button class="probe probe-ring">Fine</button>')
  expect(await focusFault(page)).toBeNull()
})
