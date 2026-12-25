/**
 * A window of the Mac narrowed to a phone's width (docs/windows.md, "A narrow window"): the system's
 * buttons lie over the page, so nothing a person reads or presses stands under them on any screen;
 * and two fingers on the trackpad do what one does on a phone, one swipe one step, the system's
 * glide after it none: the drawer, its pages, a page's Back, a sheet's own Back.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 466, height: 690 } })

/** The system's buttons, as the Mac's window lays them (`tauri.macos.conf.json`). */
const BUTTONS = { right: 72, bottom: 28 }
/** A swipe's turns and the system's glide after them, in pixels a frame. */
const PUSH = [4, 12, 26, 40, 48, 50, 46]
const GLIDE = [38, 32, 27, 23, 19, 16, 13, 10, 8, 6, 5, 4, 3, 2, 1]

/** Words, glyphs and controls under the system's buttons, by what they say. */
const UNDER = ({ right, bottom }: typeof BUTTONS) =>
  [...document.querySelectorAll<HTMLElement>('button, a, input, [role=tab], h1, h2, h3, span, svg')]
    .filter((node) => {
      const box = node.getBoundingClientRect()
      if (box.width === 0 || box.left >= right || box.top >= bottom || box.bottom <= 0) return false
      return (
        box.right > 0 && node.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      )
    })
    .map((node) => node.getAttribute('aria-label') ?? (node.textContent || node.tagName))

/** Whether the top line's empty part takes a press. */
const HELD = () => document.elementFromPoint(260, 19)?.closest('.lx-title-line') instanceof Element

/**
 * The wheel turned over (`x`, `y`) by each of `turns`, across and down, one a frame of the page's
 * own: sent from outside, a busy machine would put silences between them.
 */
const turn = (page: Page, at: { x: number; y: number }, turns: readonly (readonly number[])[]) =>
  page.evaluate(
    async ([{ x, y }, each]) => {
      for (const [deltaX = 0, deltaY = 0] of each) {
        await new Promise(requestAnimationFrame)
        const where = { clientX: x, clientY: y, bubbles: true, cancelable: true }
        document
          .elementFromPoint(x, y)
          ?.dispatchEvent(new WheelEvent('wheel', { ...where, deltaX, deltaY }))
      }
    },
    [at, turns] as const,
  )

const MIDDLE = { x: 230, y: 330 }

/** The window says where the fingers are. */
const say = (page: Page, fingers: 'down' | 'up') =>
  page.evaluate((said) => document.documentElement.setAttribute('data-trackpad', said), fingers)

/** Two fingers to the right (1) or the left (-1), and the glide; the fingers told where `told`. */
async function swipe(page: Page, way: 1 | -1, told: boolean) {
  const across = (sizes: readonly number[]) => sizes.map((by) => [-way * by])
  if (told) {
    await say(page, 'down')
    await turn(page, MIDDLE, across(PUSH))
    await say(page, 'up')
    await turn(page, MIDDLE, across(GLIDE))
  } else await turn(page, MIDDLE, across([...PUSH, ...GLIDE]))
  // The page's own glide, and the silence after which a push is a new one.
  await page.waitForTimeout(500)
}

async function opened(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener('readystatechange', () =>
      document.documentElement.setAttribute('data-buttons', ''),
    )
  })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
}

const drawer = (page: Page) => page.locator('.lx-nav-drawer[data-open]')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('no screen of a narrow window puts anything under the window’s own buttons', async ({
  page,
}) => {
  await opened(page)
  const clear = async (screen: string) =>
    expect(await page.evaluate(UNDER, BUTTONS), screen).toEqual([])
  await clear('the chat')
  // The line's empty part takes the press that moves the window.
  expect(await page.evaluate(HELD)).toBe(true)
  await button(page, 'Show the sidebar').click()
  await expect(drawer(page)).toBeVisible()
  await page.waitForTimeout(500)
  for (const tab of ['Sessions', 'Files', 'Git', 'Tabs']) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await clear(tab)
  }
  // The drawer's top moves the window, as the chat's does.
  const strip = page.locator('.lx-nav-drawer > [data-window-drag]')
  await expect(strip).toHaveCSS('height', '38px')
  await page
    .locator('.lx-nav-capsule')
    .getByRole('button', { name: /Search/ })
    .click()
  await clear('the search')
  await page.keyboard.press('Escape')
  if (!(await drawer(page).isVisible())) await button(page, 'Show the sidebar').click()
  await page.locator('.lx-nav-capsule').getByRole('button', { name: 'Settings' }).click()
  await page.waitForTimeout(500)
  await clear('Settings')
})

test('the top line stays beside the window’s buttons while a chat is read', async ({ page }) => {
  await opened(page)
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  for (const words of ['one', 'two', 'three', 'four', 'five']) {
    await message.fill(`say ${words}`)
    await button(page, 'Send').click()
    await expect(page.getByText(words, { exact: true })).toBeVisible({ timeout: 10000 })
  }
  const line = page.locator('.lx-title-line')
  const scroll = (top: number) =>
    page.locator('.lx-scroller').evaluate((node, to) => node.scrollTo(0, to), top)
  await page.setViewportSize({ width: 466, height: 480 })
  const down = async () => {
    for (const top of [0, 60, 120, 180, 240, 300]) {
      await scroll(top)
      await page.waitForTimeout(30)
    }
  }
  await down()
  await expect(line).not.toHaveAttribute('data-away')
  // Full screen has no buttons of the window's: there the line steps aside, as on a phone.
  await page.evaluate(() => document.documentElement.removeAttribute('data-buttons'))
  await down()
  await expect(line).toHaveAttribute('data-away')
})

test('Escape shuts the sheet over the drawer and leaves the drawer', async ({ page }) => {
  await opened(page)
  await button(page, 'Show the sidebar').click()
  await page.locator('.lx-nav-places button').first().click()
  await expect(page.locator('.lx-where-sheet')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.lx-where-sheet')).toHaveCount(0)
  await expect(drawer(page)).toBeVisible()
})

for (const told of [false, true]) {
  const how = told ? 'the window tells of the fingers' : 'a browser tells nothing of them'
  test(`two fingers open the drawer, turn its pages and shut it (${how})`, async ({ page }) => {
    await opened(page)
    const tab = page.locator('.lx-nav-drawer [role=tab][aria-selected=true]')
    await swipe(page, -1, told)
    await expect(drawer(page)).toHaveCount(0)
    await swipe(page, 1, told)
    await expect(drawer(page)).toBeVisible()
    for (const next of ['Files', 'Git', 'Tabs']) {
      await swipe(page, -1, told)
      await expect(tab).toHaveText(next)
    }
    await swipe(page, 1, told)
    await expect(tab).toHaveText('Git')
    await swipe(page, -1, told)
    await swipe(page, -1, told)
    await expect(drawer(page)).toHaveCount(0)
  })

  test(`two fingers to the right are a page’s Back (${how})`, async ({ page }) => {
    await opened(page)
    const title = page.locator('.lx-title-line .lx-line-name')
    await button(page, 'Show the sidebar').click()
    await page.locator('.lx-nav-capsule').getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: /^Appearance/ }).click()
    await expect(title).toHaveText('Appearance')
    await swipe(page, 1, told)
    await expect(title).toHaveText('Settings')
    await swipe(page, 1, told)
    await expect(page.locator('.lx-layer-main')).toHaveCount(0)
    await expect(drawer(page)).toHaveCount(0)
  })
}

test('a swipe over the drawer’s own glide leaves it whole: shut is shut, and it opens again', async ({
  page,
}) => {
  // The glide is what the second swipe comes over: it plays only with motion.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await opened(page)
  const push = async (way: 1 | -1, at = MIDDLE) => {
    await say(page, 'down')
    await turn(
      page,
      at,
      PUSH.map((by) => [-way * by]),
    )
    await say(page, 'up')
  }
  await push(1)
  await expect(drawer(page)).toBeVisible()
  await page.getByRole('tab', { name: 'Tabs', exact: true }).click()
  await page.waitForTimeout(600)
  await push(-1)
  // Over the chat, already most of the way back.
  await push(-1, { x: 440, y: 330 })
  await expect(drawer(page)).toHaveCount(0)
  await page.waitForTimeout(600)
  await push(1)
  await expect(drawer(page)).toBeVisible()
})

test('fingers that hold still hold the chat, and a scroll down opens nothing', async ({ page }) => {
  await opened(page)
  const away = () =>
    page
      .locator('.lx-title-line')
      .evaluate((line) => new DOMMatrix(getComputedStyle(line).transform).m41)
  await say(page, 'down')
  await turn(page, MIDDLE, [[-6], [-12], [-18], [-18], [-12], [-6]])
  await page.waitForTimeout(100)
  const held = await away()
  expect(held).toBeGreaterThan(40)
  await page.waitForTimeout(400)
  expect(await away()).toBe(held)
  await say(page, 'up')
  await expect.poll(away).toBe(0)
  await expect(drawer(page)).toHaveCount(0)
  await say(page, 'down')
  const down = Array.from({ length: 10 }, (_, at) => [at % 3 ? 0 : -3, 30])
  await turn(page, MIDDLE, down)
  await say(page, 'up')
  await expect(drawer(page)).toHaveCount(0)
})
