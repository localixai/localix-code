/**
 * The window over other apps as a person uses it, in a browser that draws it: an answer is asked for
 * where the field was, under the line that has Stop; at work it is one line, which a press unfolds and
 * typing gives its field back; a long answer opens at its top; another project is a press away; a question from another session is a mark of
 * the shelf; the sessions before are a press away; left, the chat goes back into the shelf; a picture opened large goes
 * back to the talk.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const opened = async (page: Page, state: string): Promise<void> => {
  await page.goto(`/?spot=${state}`)
  await page.waitForSelector('html[data-pressed]')
}

/** What is seen of a mark of the shelf: its button has no size of its own. */
const markOf = (page: Page, name: string | RegExp) =>
  page.locator('.lx-shelf').getByRole('button', { name }).locator('.lx-shelf-mark')

test('a question stands in the field’s place at once, under the line that can stop the work', async ({
  page,
}) => {
  await opened(page, 'runs')
  await expect(page.locator('.lx-composer-input')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Allow', exact: true })).toBeVisible()
})

test('over a question the talk is a press on the line away', async ({ page }) => {
  await opened(page, 'runs')
  const said = page.locator('.lx-log').getByText('The rounding is one now')
  await expect(said).toHaveCount(0)
  await page.getByTitle('Show the session').click()
  await expect(said).toBeVisible()
  await expect(page.getByRole('button', { name: 'Allow', exact: true })).toBeVisible()
})

test('at work the window is one line, and typing gives it its field back', async ({ page }) => {
  await opened(page, 'working')
  const field = page.locator('.lx-composer-input')
  await expect(page.getByText('I read how the cart')).toBeVisible()
  await expect(field).toBeHidden()
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(1)
  await page.keyboard.type('and the address')
  await expect(field).toHaveText('and the address')
})

test('all of the talk is there to scroll, and an answer is read from its beginning', async ({
  page,
}) => {
  await opened(page, 'whole')
  const first = page.getByText('each line by itself')
  const starts = page.locator('.lx-scroller')
  const top = await starts.evaluate((node) => node.scrollTop)
  expect(top).toBeGreaterThan(0)
  await expect(page.getByText('And why does the receipt', { exact: false }).last()).toBeInViewport()
  await expect(first).not.toBeInViewport()
  await starts.hover()
  await page.mouse.wheel(0, -1000)
  await expect(first).toBeInViewport()
})

test('what was said before stands over the last answer', async ({ page }) => {
  await opened(page, 'whole-short')
  await expect(page.getByText('each line by itself')).toBeInViewport()
  await expect(page.locator('.lx-composer-input')).toBeVisible()
})

test('another session asks by its mark, whose press has its question here, answered by a press', async ({
  page,
}) => {
  await opened(page, 'works-open-asks')
  // The window is as it was, with its field.
  await expect(page.locator('.lx-composer-input')).toBeVisible()
  await markOf(page, 'Why does the total differ?: Asks you').click()
  await expect(page.locator('.lx-composer-input')).toHaveCount(0)
  await expect(page.locator('.lx-spot').getByRole('button', { name: /^Allow/ })).toBeVisible()
})

test('a question is whole in its card as the pointer comes, and stays for who crosses over to it', async ({
  page,
}) => {
  await opened(page, 'works-open-asks')
  await page.getByRole('button', { name: 'Fold' }).click()
  await page.mouse.move(4, 4)
  const shelf = page.getByRole('navigation', { name: 'Sessions' })
  await expect(shelf).toHaveAttribute('data-stage', 'rest')
  const { x = 0, y = 0, width = 0, height = 0 } = (await shelf.boundingBox()) ?? {}
  await page.mouse.move(x + width - 3, y + height / 2)
  await expect(shelf).toHaveAttribute('data-stage', 'marks')
  await markOf(page, 'Why does the total differ?: Asks you').hover()
  const ask = shelf.getByRole('region', { name: /asks you$/ })
  await expect(ask.locator('.lx-ask')).toBeVisible()
  await ask.hover()
  await expect(ask.getByRole('button', { name: /^Allow/ })).toBeVisible()
})

test('resting on a session has its chat beside the shelf, and leaving takes it back', async ({
  page,
}) => {
  await opened(page, 'folded')
  const shelf = page.getByRole('navigation', { name: 'Sessions' })
  const { x = 0, y = 0, width = 0, height = 0 } = (await shelf.boundingBox()) ?? {}
  await page.mouse.move(x + width - 3, y + height / 2)
  await expect(shelf).toHaveAttribute('data-stage', 'marks')
  await markOf(page, /: Working$/).hover()
  await expect(page.locator('.lx-shelf-chat .lx-spot-open')).toBeVisible()
  await page.mouse.move(4, 4)
  await expect(page.locator('.lx-spot-open')).toHaveCount(0)
  await expect(shelf).toHaveAttribute('data-stage', 'rest')
})

test('a long answer opens at its top', async ({ page }) => {
  await opened(page, 'long')
  const scroller = page.locator('.lx-scroller')
  await expect(scroller).toBeVisible()
  const sizes = await scroller.evaluate((node) => [
    node.scrollTop,
    node.scrollHeight,
    node.clientHeight,
  ])
  expect(sizes[0]).toBe(0)
  expect(sizes[1]).toBeGreaterThan(sizes[2] ?? 0)
})

test('another project is chosen in the window, and the next question is of it', async ({
  page,
}) => {
  await opened(page, 'project')
  await page.getByRole('menuitemradio', { name: 'atlas' }).click()
  await expect(page.locator('.lx-spot-project')).toHaveText('atlas')
  await expect(page.locator('.lx-composer-input')).toBeVisible()
})

test('Fold is the last button of the first line, at one place whatever the window shows', async ({
  page,
}) => {
  const places: number[] = []
  for (const state of ['fresh', 'working', 'says']) {
    await opened(page, state)
    const window = await page.locator('.lx-spot').boundingBox()
    const fold = await page.getByRole('button', { name: 'Fold' }).boundingBox()
    if (window === null || fold === null) throw new Error(`no way to fold ${state}`)
    places.push(Math.round(window.x + window.width - fold.x - fold.width))
  }
  expect(new Set(places).size).toBe(1)
  await page.getByRole('button', { name: 'Fold' }).click()
  await expect(page.getByRole('navigation', { name: 'Sessions' })).toBeVisible()
  await expect(page.locator('.lx-spot-open')).toHaveCount(0)
})

test('the picture, the field and the tools begin on one line, and nothing but words is in the field', async ({
  page,
}) => {
  for (const state of ['fresh', 'words', 'commands', 'says']) {
    await opened(page, state)
    const starts = await page.evaluate(() => {
      const window = document.querySelector('.lx-spot-open')
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('.lx-composer-input .cm-line') ?? document)
      const begins = [
        document.querySelector('.lx-spot-head .lx-spot-icon')?.getBoundingClientRect(),
        range.getBoundingClientRect(),
        document.querySelector('.lx-foot-icon .lx-icon')?.getBoundingClientRect(),
      ]
      const left = window?.getBoundingClientRect().left ?? 0
      return begins.map((each) => Math.round((each?.left ?? 0) - left))
    })
    expect(
      Math.max(...starts) - Math.min(...starts),
      `${state}: ${starts.join()}`,
    ).toBeLessThanOrEqual(1)
    await expect(page.locator('.lx-dock').locator('.lx-spot-icon, .lx-spot-note')).toHaveCount(0)
  }
})

test('folded, a shelf has the sessions that go on or wait, and the chat one press away', async ({
  page,
}) => {
  await opened(page, 'folded')
  const shelf = page.getByRole('navigation', { name: 'Sessions' })
  await expect(shelf).toHaveAttribute('data-stage', 'rest')
  await expect(shelf.getByRole('button', { name: /: Working$/ })).toHaveCount(1)
  await expect(shelf.getByRole('button', { name: /: Asks you$/ })).toHaveCount(1)
  await expect(shelf.getByRole('button', { name: 'Open Chat' })).toHaveCount(1)
})

test('an answer that comes looks out by itself with its words, and goes back', async ({ page }) => {
  await opened(page, 'works')
  const shelf = page.getByRole('navigation', { name: 'Sessions' })
  await expect(shelf).toHaveAttribute('data-stage', 'card')
  await expect(shelf.getByText('The receipt rounds once more.')).toBeVisible()
  await expect(shelf).toHaveAttribute('data-stage', 'rest', { timeout: 8000 })
  await expect(shelf.getByRole('button', { name: /: Done$/ })).toHaveCount(1)
})

test('with the shelf turned off it is there while something goes on or waits', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lx-preferences', '{"smallCorner":false}'))
  await opened(page, 'works')
  await expect(page.getByRole('navigation', { name: 'Sessions' })).toBeVisible()
})

test('an answer has the way to Localix Code at hand, and the chat’s own tools under it', async ({
  page,
}) => {
  await opened(page, 'says')
  for (const name of ['Open in Localix Code', 'Copy', 'Speak'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(
    page.locator('.lx-composer-foot .lx-model-chip, .lx-composer-foot .lx-pickers'),
  ).not.toHaveCount(0)
})

test('the sessions before are listed by the stack, and one that is picked goes on', async ({
  page,
}) => {
  await opened(page, 'sessions')
  const before = page.getByRole('option')
  await expect(before.first()).toBeVisible()
  // Its title: the one that is open says neither project nor time.
  const words = ((await before.nth(1).textContent()) ?? '').replace(/atlas · .*$/, '')
  // By the keys alone, which go back to the field.
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(before).toHaveCount(0)
  await expect(page.locator('.lx-composer-input')).toBeFocused()
  // By the keys the search of sessions has in Localix Code.
  await page.keyboard.press('Meta+Shift+A')
  await expect(before.first()).toContainText(words)
})

for (const [way, back] of [
  ['its line', (page: Page) => page.getByRole('button', { name: 'Back from Screenshot' }).click()],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
] as const) {
  test(`a picture opened large goes back to the talk by ${way}`, async ({ page }) => {
    await opened(page, 'enlarged')
    const large = page.getByRole('dialog', { name: 'Screenshot' })
    await expect(large).toBeVisible()
    // As tall as the picture is, with nothing left empty over and under it.
    const [stage, picture] = [
      await large.boundingBox(),
      await large.getByRole('img', { name: 'Screenshot' }).boundingBox(),
    ]
    expect(Math.abs((stage?.height ?? 0) - (picture?.height ?? 0))).toBeLessThan(2)
    await back(page)
    await expect(large).toHaveCount(0)
    await expect(page.locator('.lx-composer-input')).toBeVisible()
  })
}

test('what is only pointed at takes no one’s place: the window stands still under the pointer', async ({
  page,
}) => {
  await opened(page, 'whole-sent')
  const window = page.locator('.lx-spot')
  for (const [name, at] of [
    ['the picture', page.locator('.lx-chip-image')],
    ['the usage', page.locator('.lx-usage-button')],
  ] as const) {
    await expect(at).toBeVisible()
    await at.hover()
    const before = await window.boundingBox()
    const { x = 0, y = 0, width = 0, height = 0 } = (await at.boundingBox()) ?? {}
    for (const step of [1, 2, 3]) {
      await page.mouse.move(x + width / 2 + step, y + height / 2)
      expect([name, await page.locator('.lx-in-page').count()]).toEqual([name, 0])
    }
    expect(await window.boundingBox()).toEqual(before)
  }
})
