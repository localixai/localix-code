/**
 * A chat whose steps are heavy, on a phone (LXD-055): it opens with its first message in reach,
 * the steps' long output left with the computer, and a step read whole as it is opened.
 */
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

/** What each step prints, several times more than a page of history holds. */
const STEP_BYTES = 300_000

test('a heavy chat reads back to its first message, and a step loads as it is opened', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await page.goto('/')
  const message = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(message).toBeVisible({ timeout: 20000 })
  const send = async (words: string) => {
    await message.fill(words)
    await page.getByRole('button', { name: /^Send/ }).click()
  }
  await send('say the first of all')
  await expect(page.getByText('the first of all', { exact: true })).toBeVisible()
  await send(`flood 6 ${STEP_BYTES}`)
  const chain = page.locator('.lx-activity-line').first()
  await expect(chain).toContainText('6 commands', { timeout: 20000 })
  // A turn goes on while the page starts again: the history is the daemon's own, from memory.
  await send('slow 600 100')
  await expect(page.getByText('slow 600 100', { exact: true })).toBeVisible({ timeout: 20000 })
  await page.reload()
  // Two megabytes of steps stand between the end and the first message; it comes at once.
  await expect(page.getByText('the first of all', { exact: true })).toBeAttached({ timeout: 10000 })
  await expect(chain).toContainText('6 commands')
  await chain.click()
  const step = page.locator('.lx-step').first()
  await step.locator('.lx-fold-line').first().click()
  const body = step.locator('.lx-tool-body')
  await expect(body).toBeVisible()
  await expect(step.locator('.lx-tool-rest')).toHaveCount(0, { timeout: 10000 })
  const shown = await body.evaluate((node) => (node.textContent ?? '').length)
  expect(shown).toBeGreaterThan(8 * 1024)
})
