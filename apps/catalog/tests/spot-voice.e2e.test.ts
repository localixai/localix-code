/**
 * Speaking in the window over other apps, as it is drawn: the line under the field keeps its height
 * whatever stands at its end, the words are read over before they go, and the question of a language
 * is the window itself.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 620, height: 700 } })

const boxOf = async (page: Page, selector: string) => {
  const box = await page.locator(selector).boundingBox()
  if (box === null) throw new Error(`${selector} is not drawn`)
  return box
}

test('the microphone, the check and Send take one place, and the window stays as high', async ({
  page,
}) => {
  await page.goto('/?spot=typed')
  await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
  const [quiet, speak] = [await boxOf(page, '.lx-spot'), await boxOf(page, '[aria-label="Speak"]')]
  await page.goto('/?spot=listens')
  await expect(page.getByRole('button', { name: 'Done (Enter)' })).toBeVisible()
  expect(await boxOf(page, '.lx-spot')).toEqual(quiet)
  expect(await boxOf(page, '.lx-send')).toEqual(speak)
  await expect(page.getByRole('button', { name: /^Fix/ })).toHaveCount(0)
})

test('what was said stands in the field to be read over, and Return then sends it', async ({
  page,
}) => {
  await page.goto('/?spot=speaks')
  await expect(page.locator('.lx-voice-words')).toContainText('queue', { timeout: 15_000 })
  await page.keyboard.press('Enter')
  await expect(page.locator('.lx-voice-words')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('queue')
  await expect(page.locator('.lx-spot-open')).toHaveAttribute('data-face', 'fresh')
  await page.keyboard.press('Enter')
  await expect(page.locator('.lx-spot-open')).not.toHaveAttribute('data-face', 'fresh')
})

test('Escape drops the voice and leaves the window open', async ({ page }) => {
  await page.goto('/?spot=speaks')
  await expect(page.locator('.lx-voice-words')).toContainText('queue', { timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(page.locator('.lx-voice-words')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Fix/ })).toBeVisible()
})

test('spoken to while its agent works, the line opens, also before the agent has said a word', async ({
  page,
}) => {
  await page.goto('/?spot=speaks-working')
  await expect(page.locator('.lx-spot-open')).toHaveAttribute('data-face', 'answer')
  await expect(page.getByRole('button', { name: 'Done (Enter)' })).toBeVisible()
})

test('with no language yet the window asks which to bring, whole and with nothing over it', async ({
  page,
}) => {
  await page.goto('/?spot=speaks-first')
  await expect(page.getByRole('alertdialog')).toBeVisible()
  const [window, card] = [await boxOf(page, '.lx-spot'), await boxOf(page, '.lx-dialog-card')]
  expect(card.height).toBeCloseTo(window.height, 0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
})

test('a microphone that only waits is shut by the wave, and is struck through until it is pressed again', async ({
  page,
}) => {
  await page.goto('/?spot=waits')
  await page.waitForSelector('html[data-pressed]')
  await expect(page.getByText('Listening… press the wave to stop')).toBeVisible()
  await page.getByRole('button', { name: 'Stop Listening' }).click()
  await expect(page.getByRole('button', { name: 'Stop Listening' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Listen Again' }).click()
  await expect(page.getByRole('button', { name: 'Listen Again' })).toHaveCount(0)
})
