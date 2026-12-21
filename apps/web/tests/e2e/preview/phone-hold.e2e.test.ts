/**
 * A finger's long press on the phone (390×844), as Chromium's touch screen sends it (real touch
 * and pointer events, through the browser's input): held and lifted, a file's row opens its
 * actions as the one bottom sheet; held and moved, it is dragged by the same drag as a mouse's,
 * onto a folder (the move's one question) or, past the drawer's right edge, into the chat (a chip
 * of the message); a changed file of Git opens its sheet the same way. A swipe down over the chat
 * puts the keyboard away, the drawer's pages still swipe, and what a finger presses is no text to
 * select. Chromium only: WebKit's desktop engine has no touch screen to send it.
 */
import type { CDPSession, Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3 })

const row = (page: Page, path: string): Locator => page.locator(`[data-tree-path="${path}"]`)

/** One finger on the screen, through the browser's own input. */
class Finger {
  constructor(
    private readonly cdp: CDPSession,
    private readonly page: Page,
  ) {}

  private send(type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) {
    const points = type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4 }]
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  }

  down = (x: number, y: number) => this.send('touchStart', x, y)
  up = (x: number, y: number) => this.send('touchEnd', x, y)

  /** Moves from (`x0`, `y0`) to (`x`, `y`) in `steps` frames. */
  async move(from: readonly [number, number], to: readonly [number, number], steps = 10) {
    for (let step = 1; step <= steps; step += 1) {
      const x = from[0] + ((to[0] - from[0]) * step) / steps
      const y = from[1] + ((to[1] - from[1]) * step) / steps
      await this.send('touchMove', x, y)
      await this.page.waitForTimeout(16)
    }
  }
}

async function middle(of: Locator): Promise<[number, number]> {
  const box = await of.boundingBox()
  if (box === null) throw new Error('not on the screen')
  return [box.x + box.width / 2, box.y + box.height / 2]
}

/** The chat shown, the drawer shut. */
async function chat(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
}

/** The drawer open on its Files page, with the tree read. */
async function filesInDrawer(page: Page): Promise<Finger> {
  await chat(page)
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Files' }).click()
  await expect(row(page, 'notes.md')).toBeVisible({ timeout: 15000 })
  // The pages' row settles on Files before a row in it is pressed.
  await page.waitForTimeout(600)
  return new Finger(await page.context().newCDPSession(page), page)
}

test('held and lifted, a file’s row lifts, then opens its actions as the sheet', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const finger = await filesInDrawer(page)
  const [x, y] = await middle(row(page, 'notes.md'))
  await finger.down(x, y)
  await page.waitForTimeout(650)
  await expect(page.locator('[data-held]')).toHaveCount(1)
  await finger.up(x, y)
  await expect(page.locator('[data-held]')).toHaveCount(0)
  const sheet = page.locator('.lx-drawer[data-vaul-drawer]')
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('menuitem').first()).toBeVisible()
  // The lift's click did not reach the sheet's veil: the sheet stays up.
  await page.waitForTimeout(400)
  await expect(sheet).toBeVisible()
})

test('a short press is a tap, and a finger moving before the hold scrolls', async ({ page }) => {
  test.setTimeout(60_000)
  const finger = await filesInDrawer(page)
  const [x, y] = await middle(row(page, 'notes.md'))
  await finger.down(x, y)
  await finger.move([x, y], [x, y - 80], 6)
  await page.waitForTimeout(650)
  await finger.up(x, y - 80)
  await expect(page.locator('[data-held]')).toHaveCount(0)
  await expect(page.locator('.lx-drawer[data-vaul-drawer]')).toHaveCount(0)
})

test('held and moved, a file is dragged onto a folder and asked to move', async ({ page }) => {
  test.setTimeout(60_000)
  const finger = await filesInDrawer(page)
  const from = await middle(row(page, 'notes.md'))
  const onto = await middle(row(page, 'src'))
  await finger.down(...from)
  await page.waitForTimeout(650)
  // Away to the left first, as a swipe that would push the drawer shut: the row's drag keeps it.
  const left: [number, number] = [60, from[1]]
  await finger.move(from, left, 8)
  await finger.move(left, onto, 8)
  await expect(page.locator('.lx-drag-chip[data-finger]')).toBeVisible()
  await expect(page.locator('.lx-nav-drawer[data-open]')).toHaveCount(1)
  await finger.up(...onto)
  await expect(page.getByText("Move 'notes.md' into 'src'?")).toBeVisible()
  await expect(page.locator('.lx-drag-chip[data-finger]')).toHaveCount(0)
  await expect(page.locator('.lx-drawer[data-vaul-drawer]')).toHaveCount(0)
})

test('dragged to the right edge, the drawer steps away and the file drops into the chat', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const finger = await filesInDrawer(page)
  const from = await middle(row(page, 'README.md'))
  const edge: [number, number] = [380, from[1]]
  await finger.down(...from)
  await page.waitForTimeout(650)
  await finger.move(from, edge, 12)
  await page.waitForTimeout(800)
  await expect(page.locator('.lx-nav-drawer[data-open]')).toHaveCount(0)
  const message = await middle(page.getByRole('textbox', { name: 'Message', exact: true }))
  await finger.move(edge, message, 12)
  await finger.up(...message)
  await expect(page.locator('.lx-drop-zone').getByText('README.md').first()).toBeVisible()
})

test('a swipe down over the chat puts the keyboard away; the text stays', async ({ page }) => {
  test.setTimeout(60_000)
  await chat(page)
  const field = page.getByRole('textbox', { name: 'Message', exact: true })
  await field.click()
  await field.pressSequentially('kept')
  await expect(field).toBeFocused()
  const finger = new Finger(await page.context().newCDPSession(page), page)
  const box = await page.locator('.lx-session').first().boundingBox()
  if (box === null) throw new Error('no conversation')
  const top: [number, number] = [box.x + box.width / 2, box.y + 80]
  await finger.down(...top)
  await finger.move(top, [top[0], top[1] + 120], 8)
  await finger.up(top[0], top[1] + 120)
  await expect(field).not.toBeFocused()
  await expect(field).toHaveValue('kept')
})

test('a changed file in Git: held and lifted, its actions open as the sheet', async ({ page }) => {
  test.setTimeout(60_000)
  await chat(page)
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('tab', { name: 'Git' }).click()
  await page.waitForTimeout(600)
  const finger = new Finger(await page.context().newCDPSession(page), page)
  const at = await middle(page.getByRole('treeitem').filter({ hasText: 'login.ts' }).first())
  await finger.down(...at)
  await page.waitForTimeout(650)
  await finger.up(...at)
  await expect(page.locator('.lx-drawer[data-vaul-drawer] [role=menuitem]')).toHaveText([
    'Open File',
    'Stage Changes',
    'Discard Changes',
  ])
  // The lift opened no diff behind the sheet.
  await expect(page.locator('.lx-line-count')).toHaveCount(0)
})

test('a swipe to the left across the drawer’s pages still moves to the next page', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await chat(page)
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.waitForTimeout(600)
  const finger = new Finger(await page.context().newCDPSession(page), page)
  await finger.down(320, 600)
  await finger.move([320, 600], [60, 600], 10)
  await finger.up(60, 600)
  await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
})

/** How the page lets `locator`'s text be selected. */
const select = (locator: Locator) => locator.evaluate((node) => getComputedStyle(node).userSelect)

test('what a finger presses is no text to select; a change’s code still is', async ({ page }) => {
  test.setTimeout(60_000)
  await chat(page)
  const add = page.getByRole('button', { name: 'Add to the message', exact: true })
  expect(await select(add)).toBe('none')
  // An empty place under a finger selects nothing, not even the nearest words.
  expect(await select(page.locator('.lx-draft-body'))).toBe('none')
  // A notice's words are read and may be copied.
  const notice = page.locator('.lx-alert-words').first()
  if ((await notice.count()) > 0) expect(await select(notice)).not.toBe('none')
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  expect(await select(page.getByRole('tab', { name: 'Files' }))).toBe('none')
  await page.getByRole('tab', { name: 'Git' }).click()
  await page.waitForTimeout(600)
  const change = page.getByRole('treeitem').filter({ hasText: 'login.ts' }).first()
  expect(await select(change)).toBe('none')
  await change.click()
  // A change's code is read and copied: it keeps its selection.
  const said = page.locator('.lx-diff-code').first()
  await expect(said).toBeVisible({ timeout: 15000 })
  expect(await select(said)).not.toBe('none')
})
