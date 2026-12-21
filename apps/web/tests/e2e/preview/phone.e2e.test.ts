/**
 * The browser's window on a phone (390×844 under a finger): one top line and no rail, tabs or
 * status bar; the side as the drawer across the whole screen, the machine and the project its
 * large rows, pulled out by a finger one to one and swiped or sent Back shut; a file in a bottom
 * sheet over the drawer it came from, shut by Close or the browser's Back with the drawer left
 * where it was; ⋯ as a bottom sheet; Settings in a sheet at half the screen; and
 * every control a finger's 44px to press. Run in Chromium and WebKit, which stand in for a touch
 * screen.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  deviceScaleFactor: 3,
})

/** The controls in sight a finger presses smaller than 44px, counting a press area that reaches
 *  past the control's box (`::before`, as an icon button's). */
const SMALL = () =>
  [...document.querySelectorAll<HTMLElement>('button, [role=tab], [role=menuitem], textarea')]
    .filter((node) => {
      const box = node.getBoundingClientRect()
      if (box.width === 0 || box.bottom < 0 || box.top > innerHeight) return false
      const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      if (at?.closest('button, [role=tab], [role=menuitem], textarea') !== node) return false
      const reach = getComputedStyle(node, '::before')
      const reaches = reach.content !== 'none' && reach.position === 'absolute'
      const width = Math.max(box.width, reaches ? parseFloat(reach.width) || 0 : 0)
      const height = Math.max(box.height, reaches ? parseFloat(reach.height) || 0 : 0)
      return width < 44 || height < 44
    })
    .map((node) => node.getAttribute('aria-label') ?? node.textContent ?? node.tagName)

/**
 * A finger's touch at (`x`, `y`), on what is there, as the phone's browser sends it: an event of
 * the touch's type with its touches (a desktop engine builds no `Touch` of its own).
 */
const touch = (page: Page, type: string, x: number, y = 420) =>
  page.evaluate(
    ([kind, atX, atY]) => {
      const target = document.elementFromPoint(atX, atY) ?? document.body
      const one = { identifier: 1, target, clientX: atX, clientY: atY }
      const event = new Event(kind, { bubbles: true, cancelable: true })
      const touches = kind === 'touchend' ? [] : [one]
      Object.defineProperty(event, 'touches', { value: touches })
      Object.defineProperty(event, 'changedTouches', { value: [one] })
      target.dispatchEvent(event)
    },
    [type, x, y] as const,
  )

/** A finger drawn from `from` to `to` in steps a frame apart, let go unless `hold`. */
async function drag(page: Page, from: number, to: number, hold = false) {
  await touch(page, 'touchstart', from)
  for (let step = 1; step <= 10; step += 1) {
    await touch(page, 'touchmove', from + ((to - from) * step) / 10)
    await page.waitForTimeout(16)
  }
  if (!hold) await touch(page, 'touchend', to)
}

/** How far the chat is pushed aside by the drawer under it, in pixels. */
const shown = (page: Page) =>
  page.evaluate(
    () => document.querySelector('.lx-work-row > .lx-nav-drawer ~ *')?.getBoundingClientRect().left,
  )

/** Where the drawer's left edge stands as it comes in under the chat. */
const drawerLeft = (page: Page) =>
  page.evaluate(() => document.querySelector('.lx-nav-drawer')?.getBoundingClientRect().left)

test('the drawer follows a finger out and back, and Back shuts it', async ({ page }) => {
  test.setTimeout(60_000)
  const drawer = page.locator('.lx-nav-drawer')
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  // Held partway, the chat's edge is under the finger, one to one, and the drawer comes in under
  // it at a third of that pace.
  await drag(page, 60, 200, true)
  expect(Math.round((await shown(page)) ?? 0)).toBe(140)
  expect(Math.round((await drawerLeft(page)) ?? 0)).toBe(Math.round((140 - 390) * 0.3))
  await page.waitForTimeout(150)
  await touch(page, 'touchend', 200)
  await expect(drawer).toHaveAttribute('data-open', 'true')
  await expect(page.locator('.lx-nav-rows').getByText('alpha', { exact: true })).toBeVisible()
  // A swipe to the left is the pages' before the last (they scroll on); past the last it shuts
  // the drawer.
  await drag(page, 300, 120)
  await page.waitForTimeout(500)
  await expect(drawer).toHaveAttribute('data-open', 'true')
  await page.getByRole('tab', { name: 'Terminals' }).click()
  await expect(page.getByRole('tab', { name: 'Terminals' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  // The row slides to its last page before the swipe is the drawer's.
  await page.waitForTimeout(600)
  await drag(page, 300, 60)
  await expect(drawer).not.toHaveAttribute('data-open')
  // Opened again by its button, the browser's Back shuts it and leaves the chat in place.
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await expect(drawer).toHaveAttribute('data-open', 'true')
  await page.goBack()
  await expect(drawer).not.toHaveAttribute('data-open')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
})

/** The document's sheet, by its head. */
const docSheet = (page: Page) => page.locator('.lx-phone-sheet[data-vaul-drawer]')

test('a phone has one line, a drawer and sheets over it', async ({ page }) => {
  test.setTimeout(60_000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await expect(page.locator('.lx-shut-side, .lx-work-foot')).toHaveCount(0)
  await expect(page.getByRole('tablist', { name: 'Chat' })).toBeHidden()
  expect(await page.evaluate(SMALL)).toEqual([])
  // The drawer: the project on top, Files in it; a file rises in a sheet over it.
  await button('Show the sidebar').click()
  await expect(page.locator('.lx-nav-rows').getByText('alpha', { exact: true })).toBeVisible()
  expect(await page.evaluate(SMALL)).toEqual([])
  await page.getByRole('tab', { name: 'Files' }).click()
  await page.getByRole('treeitem').filter({ hasText: 'notes.md' }).first().click()
  await expect(docSheet(page).locator('.lx-sheet-name')).toContainText('notes.md')
  expect(await page.evaluate(SMALL)).toEqual([])
  // Close shuts it, and the drawer is under it, on Files, where it was.
  await docSheet(page).getByRole('button', { name: 'Close', exact: true }).click()
  await expect(docSheet(page)).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')
  // Opened again, the browser's Back shuts the sheet first, then the drawer.
  await page.getByRole('treeitem').filter({ hasText: 'notes.md' }).first().click()
  await expect(docSheet(page)).toBeVisible()
  await page.goBack()
  await expect(docSheet(page)).toBeHidden()
  await expect(page.locator('.lx-nav-rows')).toBeVisible()
  await page.goBack()
  await expect(page.locator('.lx-nav-rows')).toBeHidden()
  // The line has no menu of its own: on a new chat no New Chat either, only the drawer's button.
  await expect(button('More')).toHaveCount(0)
  // (The Event Center's bell joins it only while there are events, another test's ended shells.)
  await expect(
    page.locator('.lx-title-line').getByRole('button', { name: /^(?!Events$)/ }),
  ).toHaveCount(1)
  // A menu is a bottom sheet to the screen's foot, its rows a finger's size (the composer's +).
  await button('Add to the message').click()
  const sheet = page.locator('.lx-drawer[data-vaul-drawer]')
  await expect(sheet).toBeVisible()
  // Measured once it has slid in: it rests on the screen's foot.
  await expect
    .poll(async () => {
      const foot = await sheet.boundingBox()
      return Math.round((foot?.y ?? 0) + (foot?.height ?? 0))
    })
    .toBe(844)
  expect(await page.evaluate(SMALL)).toEqual([])
  // A tap above it shuts it.
  await page.mouse.click(195, 200)
  await expect(sheet).toBeHidden()
  // The drawer's Settings takes the screen under the line's Back, which returns to the chat.
  await button('Show the sidebar').click()
  await page.locator('.lx-nav-capsule').getByRole('button', { name: 'Settings' }).click()
  await expect(page.locator('.lx-title-line .lx-line-name')).toHaveText('Settings')
  expect(await page.evaluate(SMALL)).toEqual([])
  await button('Back').click()
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible()
})

test('a drawer tab pressed is chosen at once, and the pages come to it past those between', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  await tab('Terminals').click()
  await expect(tab('Terminals')).toHaveAttribute('aria-selected', 'true')
  // The slide passed Files and Git: it came to rest on Terminals, not on a page between.
  await page.waitForTimeout(800)
  await expect(tab('Terminals')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: 'Terminals' })).not.toHaveAttribute('inert')
  await tab('Sessions').click()
  await page.waitForTimeout(800)
  await expect(tab('Sessions')).toHaveAttribute('aria-selected', 'true')
})

test('Git on a finger: a row’s sheet, its discard asked first, a diff’s steps', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await button('Show the sidebar').click()
  await page.getByRole('tab', { name: 'Git' }).click()
  await expect(page.getByRole('tab', { name: 'Git' })).toHaveAttribute('aria-selected', 'true')
  // The pages' row settles on Git before a row in it is pressed.
  await page.waitForTimeout(600)
  // No hover-only buttons. A finger holds the row (`phone-hold.e2e.test.ts`, Chromium's touch);
  // here, in WebKit too, its ⋯ kept out of sight for assistive tools is activated as a reader
  // does: the sheet opens, Discard apart and asked first.
  await expect(page.locator('.gr-acts')).toHaveCount(0)
  await button('Actions for login.ts').dispatchEvent('click')
  await expect(page.locator('.lx-drawer[data-vaul-drawer] [role=menuitem]')).toHaveText([
    'Open File',
    'Stage Changes',
    'Discard Changes',
  ])
  await page.getByRole('menuitem', { name: 'Discard Changes' }).click()
  await expect(page.getByText('Discard Changes?')).toBeVisible()
  await button('Cancel').click()
  await expect(page.getByRole('treeitem').filter({ hasText: 'login.ts' })).toBeVisible()
  // A tap opens the diff in a sheet; › steps to the next changed file without the list.
  await page.getByRole('treeitem').filter({ hasText: 'login.ts' }).first().click()
  await expect(docSheet(page).locator('.lx-line-count')).toHaveText('2 of 4')
  await button('Next Change').click()
  await expect(docSheet(page).locator('.lx-sheet-name')).toContainText('session.ts')
  await expect(docSheet(page).locator('.lx-line-count')).toHaveText('3 of 4')
  // A tap on the sliver above the sheet shuts it; Git is under it as it was.
  await page.mouse.click(195, 6)
  await expect(docSheet(page)).toBeHidden()
  await expect(page.getByRole('tab', { name: 'Git' })).toHaveAttribute('aria-selected', 'true')
})

test('Machines on a phone’s screen: the list, the machine’s facts, and no pairing code', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible({ timeout: 20000 })
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: /^Computers/ }).click()
  // The page takes the screen under the top line, which names it and leads Back.
  await expect(page.locator('.lx-title-line .lx-line-name')).toHaveText('Computers')
  const list = page.getByRole('region', { name: 'Computers' })
  // The list, the one in use marked, each row a finger's size.
  await expect(list.getByRole('button', { name: /^Test machine/ })).toBeVisible()
  expect(await page.evaluate(SMALL)).toEqual([])
  // A new device joins through the account: no code is made here.
  await expect(list.getByRole('button', { name: 'Pair a Device', exact: true })).toHaveCount(0)
  // The machine's own page says how it stands.
  await list.getByRole('button', { name: /^Test machine/ }).click()
  await expect(page.getByText('Running', { exact: true })).toBeVisible()
})
