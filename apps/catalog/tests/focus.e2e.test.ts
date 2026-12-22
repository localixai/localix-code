/**
 * The keyboard reaches every story's controls and shows where it is: pressing Tab moves the focus
 * forward through what a person can see, each stop showing that it has the focus and having a
 * name, its ring whole and round, and the focus never gets stuck on one control, nor drops out
 * of the page while there is more to reach (TERM-119).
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

/**
 * What Tab left unreached as the focus went out of the page, or null when it was past the last
 * control: a control that hides itself as it takes the focus, or a surface shut under it, drops
 * the focus to the page, which looks like the end of the walk.
 */
function leftBehind(): string | null {
  const last = (window as unknown as { lastFocus?: Element }).lastFocus
  const seen = [...document.querySelectorAll<HTMLElement>('body *')].filter(
    (node) =>
      !node.matches(':disabled') &&
      node.closest('[inert]') === null &&
      node.checkVisibility({ visibilityProperty: true }),
  )
  const lost = last !== undefined && !seen.some((node) => node === last)
  const missed = lost
    ? last
    : seen.find(
        (node) =>
          node.tabIndex >= 0 &&
          (last === undefined ||
            (last.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0),
      )
  if (missed === undefined) return null
  const name = (missed.getAttribute('aria-label') ?? missed.textContent?.trim() ?? '').slice(0, 60)
  return lost ? `lost with "${name}", which went as it had the focus` : `out before "${name}"`
}

/** How many Tab presses each story is walked with: enough for a screen's controls. */
const STOPS = 30

/** The screens (the fixtures' stories), as the catalogue lists them. */
async function screens(page: Page): Promise<Frame[]> {
  return (await frames(page)).filter((frame) => frame.fit === 'widths')
}

/** The walk is done in parts side by side, each every so-manyth story. */
const PARTS = [0, 1, 2, 3] as const

for (const part of PARTS)
  test(`every story is walked by Tab with a visible, named focus, part ${part + 1}`, async ({
    page,
  }) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1024, height: 800 })
    const found: string[] = []
    const own = (await screens(page)).filter((_, index) => index % PARTS.length === part)
    for (const { label: name, src } of own) {
      await page.goto(`/${src}&width=720&height=720`)
      // Drawn once it has pressed, pointed at and typed what it names (`frame.tsx`).
      await page.locator('html[data-pressed]').waitFor({ state: 'attached', timeout: 15_000 })
      // A surface opened by the story has the focus already, wherever it stands on the page.
      await page.evaluate(() => {
        const node = document.activeElement
        if (node !== null && node !== document.body)
          (window as unknown as { lastFocus?: Element }).lastFocus = node
      })
      let same = 0
      for (let stop = 0; stop < STOPS; stop += 1) {
        await page.keyboard.press('Tab')
        // Past the last control the focus leaves the page: the walk is over (`leftBehind` holds it
        // to that). The same element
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
        if (where === 'out') {
          const left = await page.evaluate(leftBehind)
          if (left !== null) found.push(`${name} stop ${stop + 1}: the focus is ${left}`)
          break
        }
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

test('a stop out of sight, without a ring, with a cut or square one or without a name is caught', async ({
  page,
}) => {
  await page.goto('/?story=list&width=380&height=720')
  await page.locator('#root > *').first().waitFor()
  await page.addStyleTag({
    content:
      '.probe { margin: 8px } .probe, .probe button { border-radius: 4px } .probe-square { border-radius: 0 !important } .probe-ring:focus { outline: 2px solid red } .probe-flat:focus { outline: none; box-shadow: none }',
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
  await focus(
    '<div class="probe" style="width:60px;overflow:hidden"><button class="probe-ring" style="width:60px">Cut</button></div>',
  )
  expect(await focusFault(page)).toContain('ring is cut')
  await focus('<button class="probe probe-ring probe-square">Square</button>')
  expect(await focusFault(page)).toContain('ring is square')
  await focus('<button class="probe probe-ring">Fine</button>')
  expect(await focusFault(page)).toBeNull()
})

test('a control that goes as it takes the focus is no end of the walk', async ({ page }) => {
  await page.goto('/?story=list&width=380&height=720')
  await page.locator('#root > *').first().waitFor()
  await page.evaluate(() => {
    const goes = document.createElement('button')
    goes.textContent = 'Goes'
    document.body.append(goes)
    goes.focus()
    ;(window as unknown as { lastFocus?: Element }).lastFocus = goes
    goes.style.visibility = 'hidden'
  })
  expect(await page.evaluate(leftBehind)).toContain('lost with "Goes"')
})
