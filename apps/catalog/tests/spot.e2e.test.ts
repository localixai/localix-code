/**
 * The window over other apps as a person uses it, in a browser that draws it: an answer is asked for
 * where the field was, under the line that has Stop; at work it is one line, which a press unfolds and
 * typing gives its field back; a long answer opens at its top; another project is a press away; a question from another app comes out of the
 * stack and folds back into it; the sessions before are a press away; folded it is a small button in the corner; a picture opened large goes
 * back to the talk.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const opened = async (page: Page, state: string): Promise<void> => {
  await page.goto(`/?spot=${state}`)
  await page.waitForSelector('html[data-pressed]')
  // As the shell's own page is, whose rules lay the window out from its foot.
  await page.evaluate(() => document.documentElement.setAttribute('data-card', ''))
}

test('a question stands in the field’s place at once, under the line that can stop the work', async ({
  page,
}) => {
  await opened(page, 'asks')
  await expect(page.getByText('Send the registration to the tax office?')).toBeVisible()
  await expect(page.locator('.lx-composer-input')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Don’t' })).toBeVisible()
})

test('an agent that is done is said to be, while it still writes', async ({ page }) => {
  await opened(page, 'done')
  await expect(page.locator('.lx-spot-line').getByText('Done', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
})

test('over a question the talk is a press on the line away', async ({ page }) => {
  await opened(page, 'asks')
  const said = page.locator('.lx-log').getByText('Everything is filled in')
  await expect(said).toHaveCount(0)
  await page.getByTitle('Show the session').click()
  await expect(said).toBeVisible()
  await expect(page.getByRole('button', { name: 'Don’t' })).toBeVisible()
})

test('at work the window is one line, and typing gives it its field back', async ({ page }) => {
  await opened(page, 'working')
  const field = page.locator('.lx-composer-input')
  await expect(page.getByText('I have the company’s papers')).toBeVisible()
  await expect(field).toBeHidden()
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(1)
  await page.keyboard.type('and the address')
  await expect(field).toHaveText('and the address')
})

test('all of the talk is there to scroll, and an answer is read from its beginning', async ({
  page,
}) => {
  await opened(page, 'whole')
  const first = page.getByText('it registers the company as an employer')
  const starts = page.locator('.lx-scroller')
  const top = await starts.evaluate((node) => node.scrollTop)
  expect(top).toBeGreaterThan(0)
  await expect(page.getByText('And what do they need', { exact: false }).last()).toBeInViewport()
  await expect(first).not.toBeInViewport()
  await starts.hover()
  await page.mouse.wheel(0, -1000)
  await expect(first).toBeInViewport()
})

for (const state of ['whole-short', 'whole-fixed'])
  test(`what was said before stands over the last answer: ${state}`, async ({ page }) => {
    await opened(page, state)
    await expect(page.getByText('it registers the company as an employer')).toBeInViewport()
    await expect(page.locator('.lx-composer-input')).toBeVisible()
  })

test('a chat that is in no app asks here, and is answered by a press', async ({ page }) => {
  await opened(page, 'other-runs')
  const ask = page.getByRole('region', { name: /asks you$/ })
  await expect(ask.getByText('Yes, proceed')).toBeVisible()
  await ask.getByRole('button', { name: 'Fold' }).click()
  await expect(ask).toHaveCount(0)
  await page.getByRole('button', { name: /: Asks you$/ }).click()
  await expect(ask).toBeVisible()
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

test('a question from another app comes out of the stack, and folds back into it', async ({
  page,
}) => {
  await opened(page, 'works-open-asks')
  const ask = page.getByRole('region', { name: 'Safari asks you' })
  await expect(ask).toBeVisible()
  // The window under it is as it was: its field, and the answer its own session goes on from.
  await expect(page.locator('.lx-composer-input')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Insert' })).toBeVisible()
  await ask.getByRole('button', { name: 'Fold' }).click()
  await expect(ask).toHaveCount(0)
  await page.getByRole('button', { name: 'Safari: Asks you' }).click()
  await expect(ask).toBeVisible()
})

test('Fold is the last button of the first line, at one place whatever the window shows', async ({
  page,
}) => {
  const places: number[] = []
  for (const state of ['typed', 'chosen', 'working', 'says']) {
    await opened(page, state)
    const window = await page.locator('.lx-spot').boundingBox()
    const fold = await page.getByRole('button', { name: 'Fold' }).boundingBox()
    if (window === null || fold === null) throw new Error(`no way to fold ${state}`)
    places.push(Math.round(window.x + window.width - fold.x - fold.width))
  }
  expect(new Set(places).size).toBe(1)
  await page.getByRole('button', { name: 'Fold' }).click()
  await expect(page.getByRole('button', { name: 'Open Wing' })).toBeVisible()
  await expect(page.locator('.lx-spot-open')).toHaveCount(0)
})

test('the picture, the field and the tools begin on one line, and nothing but words is in the field', async ({
  page,
}) => {
  for (const state of ['typed', 'chosen', 'words', 'commands']) {
    await opened(page, state)
    const starts = await page.evaluate(() => {
      const window = document.querySelector('.lx-spot-open')
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('.lx-composer-input .cm-line') ?? document)
      const begins = [
        document.querySelector('.lx-spot-head .lx-app-icon')?.getBoundingClientRect(),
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
    await expect(page.locator('.lx-dock').locator('.lx-app-icon, .lx-spot-note')).toHaveCount(0)
  }
})

test('folded it is one small button, with nothing else to press', async ({ page }) => {
  await opened(page, 'folded')
  await expect(page.getByRole('button', { name: 'Open Wing' })).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(1)
  const small = await page.locator('.lx-spot').boundingBox()
  expect(small?.width).toBe(small?.height)
})

test('with the button turned off nothing is left folded but what is at work', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lx-preferences', '{"wingCorner":false}'))
  await opened(page, 'folded')
  await expect(page.locator('.lx-spot')).toHaveCount(0)
  await opened(page, 'works')
  await expect(page.getByRole('button', { name: 'Safari: Working' })).toBeVisible()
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

test('folded, the other sessions are the pictures of their apps, and it is no taller', async ({
  page,
}) => {
  const height = async () => (await page.locator('.lx-spot').boundingBox())?.height
  await opened(page, 'folded')
  const alone = await height()
  await opened(page, 'works')
  const stack = page.getByRole('group', { name: 'Sessions in other apps' })
  await expect(stack.getByRole('button', { name: 'Safari: Working' })).toBeVisible()
  expect(await height()).toBe(alone)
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

test('the app’s own commands are found in the menu by typing, and stand in no one’s way till then', async ({
  page,
}) => {
  await opened(page, 'typed')
  await page.getByRole('button', { name: 'More' }).click()
  await expect(page.getByText('Export as PDF')).toHaveCount(0)
  await page.keyboard.type('pdf')
  await page.getByText('File › Export as PDF…').click()
  await expect(page.getByText('Chose “File › Export as PDF…”')).toBeVisible()
})
