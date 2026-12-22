/**
 * The side's three heads stand on one grid (docs/ui.md, Geometry): what each starts with is on one
 * left edge, the icon button at its end under the side's fold button, all on one middle line; a
 * changed file's letter is in one place and one type in Files and in Git; and the tabs of the side
 * and of the panes are on one line, the fold button too when the side is a rail.
 */
import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

/** What each head starts with, and the button at its end. */
const HEADS = {
  Sessions: ['.lx-work-search .lx-icon', '.lx-work-band .lx-icon-button'],
  Files: ['.lx-files-band strong', '.lx-files-band .lx-icon-button'],
  Git: ['.git-branch .glyph', '.git-more'],
} as const

async function boxOf(part: Locator) {
  const box = await part.first().boundingBox()
  if (box === null) throw new Error('the part is not on the screen')
  return { left: box.x, right: box.x + box.width, middle: box.y + box.height / 2 }
}

const view = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

async function letter(page: Page, selector: string) {
  const part = page.locator(selector).filter({ hasText: 'M' }).first()
  const type = await part.evaluate((node) => {
    const style = getComputedStyle(node)
    return [style.fontFamily, style.fontSize, style.fontWeight].join(' ')
  })
  return { type, ...(await boxOf(part)) }
}

test('the heads of Sessions, Files and Git share their edges and their middle', async ({
  page,
}) => {
  await page.goto('/')
  await expect(view(page, 'Git')).toBeVisible({ timeout: 20_000 })
  const fold = await boxOf(page.getByRole('button', { name: 'Hide the sidebar' }))
  const middles: number[] = []
  for (const [name, [first, last]] of Object.entries(HEADS)) {
    await view(page, name).click()
    await expect(page.locator(first).first()).toBeVisible()
    const [start, end] = [await boxOf(page.locator(first)), await boxOf(page.locator(last))]
    expect.soft(start.left, `${name} starts`).toBeCloseTo(16, 0)
    expect.soft(end, `${name} ends`).toMatchObject({ left: fold.left, right: fold.right })
    middles.push(start.middle, end.middle)
  }
  expect(new Set(middles.map(Math.round)).size).toBe(1)
})

test('a changed file has one letter in Files and in Git', async ({ page }) => {
  await page.goto('/')
  await view(page, 'Files').click({ timeout: 20_000 })
  const files = await letter(page, '.lx-tree-letter')
  await view(page, 'Git').click()
  const git = await letter(page, '.gr-letter')
  expect(git.type).toBe(files.type)
  expect([git.left, git.right]).toEqual([files.left, files.right])
})

test('the tabs of the side and the panes are on one line, a rail’s button too', async ({
  page,
}) => {
  await page.goto('/')
  await expect(view(page, 'Git')).toBeVisible({ timeout: 20_000 })
  const tab = await boxOf(page.locator('.lx-chat-tab'))
  expect((await boxOf(view(page, 'Git'))).middle).toBe(tab.middle)
  await page.getByRole('button', { name: 'Hide the sidebar' }).click()
  const rail = page.getByRole('button', { name: 'Show the sidebar' })
  expect((await boxOf(rail)).middle).toBe(tab.middle)
})

test('a tab of the side pointed at is lighter than the chosen one', async ({ page }) => {
  await page.goto('/')
  await view(page, 'Files').hover({ timeout: 20_000 })
  const ground = (name: string) =>
    view(page, name).evaluate((node) => getComputedStyle(node).backgroundColor)
  await expect.poll(() => ground('Files')).not.toBe('rgba(0, 0, 0, 0)')
  expect(await ground('Files')).not.toBe(await ground('Sessions'))
})
