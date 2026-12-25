/**
 * The board on the preview's real localixd, as a person works it: a card added lands in Backlog,
 * ⌥→ moves it to Todo, a drag puts a second card above it, the card opened is moved to Review by
 * its column's menu and accepted into Done, its note and a comment are kept by localixd and its
 * history says so, and the Doing limit is set. Each step is read back from what localixd keeps.
 */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const column = (page: Page, name: string) => page.locator(`section[data-column='${name}']`)
const card = (page: Page, title: string) => page.locator('.lx-board-card', { hasText: title })
/** Opens a card as a person does: a click on its title, away from its actions. */
const openCard = (page: Page, title: string) => card(page, title).locator('.lx-board-title').click()

async function openBoard(page: Page): Promise<Locator> {
  await page.goto('/')
  await expect(page.getByRole('tablist', { name: 'Chat' }).getByRole('tab')).toBeVisible({
    timeout: 20000,
  })
  await page.keyboard.press('ControlOrMeta+Shift+B')
  const field = page.getByRole('textbox', { name: 'New card in Backlog' })
  await expect(field).toBeVisible({ timeout: 15000 })
  return field
}

test('a card goes from Backlog to Done as the person moves it, its words kept', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const run = Date.now().toString(36)
  const first = `Fix the login ${run}`
  const second = `Ship the cart ${run}`
  const field = await openBoard(page)
  await field.fill(first)
  await field.press('Enter')
  await expect(column(page, 'backlog').getByText(first)).toBeVisible({ timeout: 10000 })
  await card(page, first).focus()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(column(page, 'todo').getByText(first)).toBeVisible({ timeout: 10000 })

  // A second card, dragged above the first within Todo.
  await field.fill(second)
  await field.press('Enter')
  await card(page, second).focus()
  await page.keyboard.press('Alt+ArrowRight')
  await expect(column(page, 'todo').getByText(second)).toBeVisible({ timeout: 10000 })
  await card(page, second).dragTo(card(page, first), { targetPosition: { x: 20, y: 4 } })
  await expect(column(page, 'todo').locator('.lx-board-card').filter({ hasText: run })).toHaveText(
    [new RegExp(second), new RegExp(first)],
    { timeout: 10000 },
  )

  // Opened: moved to Review by its column's menu, its note and a comment kept.
  await openCard(page, first)
  const detail = page.locator('aside.lx-card-detail')
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name: 'Todo' }).click()
  await page.getByRole('menuitemradio', { name: 'Review' }).click()
  await expect(column(page, 'review').getByText(first)).toBeVisible({ timeout: 10000 })
  const note = detail.getByRole('textbox', { name: 'Note' })
  await note.fill('Both forms\nand the reset')
  await detail.getByRole('textbox', { name: 'Title' }).click()
  const comment = detail.getByRole('textbox', { name: 'The agent reads this.' })
  await comment.fill('Use the new key')
  await comment.press('ControlOrMeta+Enter')
  await expect(comment).toHaveValue('', { timeout: 10000 })
  await expect(detail.locator('.lx-card-history')).toContainText('Use the new key')
  await expect(detail.locator('.lx-card-history')).toContainText('You moved it to Review')

  // Closed and opened again: the note is localixd's.
  await page.keyboard.press('Escape')
  await openCard(page, first)
  await expect(detail.getByRole('textbox', { name: 'Note' })).toHaveValue(
    'Both forms\nand the reset',
  )
  await detail.getByRole('button', { name: 'Accept' }).click()
  await expect(column(page, 'done').getByText(first)).toBeVisible({ timeout: 10000 })

  // The Doing limit.
  await column(page, 'doing').getByRole('button', { name: /each$/ }).click()
  await page.getByRole('menuitemradio', { name: '3 per worker' }).click()
  await expect(column(page, 'doing').getByRole('button', { name: '3 each' })).toBeVisible({
    timeout: 10000,
  })
})
