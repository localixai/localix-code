/**
 * Dragging in the Web's window on the preview rig, as a person drags: a file of the tree into
 * the chat (a chip in the message), a file onto a folder (moved after one question, Undo moves it
 * back), two files chosen with ⌘ moved together, a file from the computer onto a folder (written there), a tab before another (moved),
 * and a file onto a terminal (its path typed at the prompt). Each step's state is pictured when
 * `DRAG_SHOTS` names a folder.
 */
import { rmSync } from 'node:fs'
import { join } from 'node:path'

import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const SHOTS = process.env['DRAG_SHOTS']

// The pictures are taken in each scheme; the cases hold in both.
test.use({ colorScheme: process.env['DRAG_SCHEME'] === 'light' ? 'light' : 'dark' })

async function shot(page: Page, name: string, browser: string) {
  if (!SHOTS) return
  const scheme = await page.evaluate(() =>
    matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  )
  await page.screenshot({ path: `${SHOTS}/${name}-${browser}-${scheme}.png` })
}

/** The window with its Files view shown. */
async function files(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('tablist', { name: 'Chat' }).getByRole('tab')).toBeVisible({
    timeout: 20000,
  })
  await page.getByRole('tab', { name: 'Files' }).click()
  await expect(row(page, 'README.md')).toBeVisible({ timeout: 15000 })
}

/** The rig's project folder on this machine, as the rig tells the page. */
const rigRoot = (page: Page): Promise<string> =>
  page.evaluate(async () => {
    const said = (await (await fetch('/rig/ready', { method: 'POST' })).json()) as { root: string }
    return said.root
  })

const row = (page: Page, path: string): Locator => page.locator(`[data-tree-path="${path}"]`)

/** Holds a drag over `onto` without dropping, for a picture of the hover, then drops. */
async function dragWithPause(
  page: Page,
  from: Locator,
  onto: Locator,
  shotAs: readonly [string, string],
) {
  await from.hover()
  await page.mouse.down()
  const box = await onto.boundingBox()
  if (box === null) throw new Error('nothing to drop on')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 })
  await page.mouse.move(box.x + box.width / 2 + 2, box.y + box.height / 2, { steps: 2 })
  if (SHOTS) await page.waitForTimeout(200)
  await shot(page, ...shotAs)
  await page.mouse.up()
}

test('a file of the tree dropped in the chat becomes a chip of the message', async ({
  page,
  browserName,
}) => {
  test.setTimeout(60_000)
  await files(page)
  const message = page.getByLabel('Message', { exact: true })
  await dragWithPause(page, row(page, 'README.md'), message, ['tree-to-chat', browserName])
  await expect(page.locator('.lx-drop-zone').getByText('README.md').first()).toBeVisible()
  await shot(page, 'tree-to-chat-dropped', browserName)
})

test('a file onto a folder moves after one question, and Undo moves it back', async ({
  page,
  browserName,
}) => {
  test.setTimeout(60_000)
  await files(page)
  await dragWithPause(page, row(page, 'notes.md'), row(page, 'src'), [
    'tree-to-folder',
    browserName,
  ])
  await expect(page.getByText("Move 'notes.md' into 'src'?")).toBeVisible()
  await shot(page, 'move-question', browserName)
  await page.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(page.getByText("Moved 'notes.md' into 'src'.")).toBeVisible()
  await row(page, 'src').click()
  await expect(row(page, 'src/notes.md')).toBeVisible()
  await shot(page, 'moved', browserName)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(row(page, 'notes.md')).toBeVisible()
  await expect(row(page, 'src/notes.md')).toHaveCount(0)
})

test('files chosen with ⌘ are dragged onto a folder together', async ({ page, browserName }) => {
  test.setTimeout(60_000)
  await files(page)
  await row(page, 'notes.md').click()
  await row(page, 'README.md').click({ modifiers: ['ControlOrMeta'] })
  await expect(page.locator('[role="tree"] [aria-selected="true"]')).toHaveCount(2)
  await shot(page, 'chosen-two', browserName)
  await dragWithPause(page, row(page, 'README.md'), row(page, 'src'), [
    'chosen-to-folder',
    browserName,
  ])
  await expect(page.getByText("Move 2 items into 'src'?")).toBeVisible()
  await shot(page, 'move-question-two', browserName)
  await page.getByRole('button', { name: 'Move', exact: true }).click()
  await expect(page.getByText("Moved 2 items into 'src'.")).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(row(page, 'notes.md')).toBeVisible()
  await expect(row(page, 'README.md')).toBeVisible()
})

test('a file from the computer dropped on a folder is written there', async ({
  page,
  browserName,
}) => {
  test.setTimeout(60_000)
  await files(page)
  const name = `dropped-${browserName}.txt`
  const onto = row(page, 'src')
  const transfer = await page.evaluateHandle((named) => {
    const data = new DataTransfer()
    data.items.add(new File(['from the computer\n'], named, { type: 'text/plain' }))
    return data
  }, name)
  for (const type of ['dragenter', 'dragover', 'drop'])
    await onto.dispatchEvent(type, { dataTransfer: transfer })
  await onto.click()
  await expect(row(page, `src/${name}`)).toBeVisible({ timeout: 10000 })
  await shot(page, 'computer-to-folder', browserName)
  // The rig's project is left as it was found: the Git view of the suites after counts its changes.
  rmSync(join(await rigRoot(page), 'src', name))
})

test('a tab dropped before another moves there', async ({ page, browserName }) => {
  test.setTimeout(60_000)
  await files(page)
  await row(page, 'README.md').click()
  await row(page, 'notes.md').click()
  // The session may keep tabs of an earlier case: the last tab is dragged before the first.
  const tabs = page.getByRole('tablist', { name: 'Open' }).getByRole('tab')
  await expect(tabs.last()).toHaveText('notes.md')
  const first = (await tabs.first().textContent())?.trim() ?? ''
  await dragWithPause(page, tabs.last(), tabs.first(), ['tab-reorder', browserName])
  await expect(tabs.first()).toHaveText('notes.md')
  await expect(tabs.nth(1)).toHaveText(first)
})

test('a file dropped on a terminal is typed at its prompt', async ({ page, browserName }) => {
  test.setTimeout(60_000)
  await files(page)
  await page.getByRole('button', { name: 'Terminal', exact: true }).click()
  const screen = page.locator('.lx-tty-body').first()
  await expect(screen).toBeVisible({ timeout: 15000 })
  await dragWithPause(page, row(page, 'README.md'), screen, ['tree-to-terminal', browserName])
  await expect(screen).toContainText('README.md', { timeout: 10000 })
  await shot(page, 'terminal-typed', browserName)
})
