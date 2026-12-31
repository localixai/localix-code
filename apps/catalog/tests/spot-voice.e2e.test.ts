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
  await expect(page.getByRole('dialog', { name: 'Languages You Speak' })).toBeVisible()
  const [window, card] = [await boxOf(page, '.lx-spot'), await boxOf(page, '.lx-dialog-card')]
  expect(card.height).toBeCloseTo(window.height, 0)
  // The list of every language scrolls in it, and never makes it as tall as the screen.
  expect(window.height).toBeLessThan(560)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Languages You Speak' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
})

test('a call is a card over the app, unfolds to its session and back, and is held and ended from both', async ({
  page,
}) => {
  await page.goto('/?spot=call-answers')
  await page.waitForSelector('html[data-pressed]')
  const card = page.getByRole('group', { name: 'Call' })
  await expect(card).toContainText('The form is filled in. Shall I send it?')
  await expect(page.locator('.lx-composer')).toBeHidden()
  await expect(card).toHaveAttribute('data-phase', 'speaks')
  const end = card.getByRole('button', { name: 'Hang Up' })
  const before = await end.boundingBox()
  await card.getByRole('button', { name: 'Stop Speaking' }).click()
  await expect(card).toHaveAttribute('data-phase', 'listens')
  await expect(card.getByRole('button', { name: 'Mute the Answers' })).toBeVisible()
  expect(await end.boundingBox()).toEqual(before)
  await card.getByRole('button', { name: 'Hold the Call' }).click()
  await expect(card).toContainText('On hold')
  await card.getByRole('button', { name: 'Show the Session' }).click()
  await expect(page.locator('.lx-composer')).toBeVisible()
  await expect(card).toContainText('On hold')
  await page.getByRole('button', { name: 'Fold' }).click()
  await expect(page.locator('.lx-composer')).toBeHidden()
  await card.getByRole('button', { name: 'Go On' }).click()
  await card.getByRole('button', { name: 'Hang Up' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Call' })).toBeVisible()
  await page.getByRole('button', { name: 'Call' }).click()
  await expect(card).toContainText('0:0')
})

test('what is said on a call is read on its card, and its buttons stay where they are', async ({
  page,
}) => {
  await page.goto('/?spot=call-hears')
  const card = page.getByRole('group', { name: 'Call' })
  const end = page.getByRole('button', { name: 'Hang Up' })
  await expect(card).toContainText('Listening…')
  const [before, wide] = [await end.boundingBox(), await card.boundingBox()]
  await expect(card).toContainText('queue', { timeout: 15_000 })
  await expect(card.locator('.lx-call-line')).toHaveAttribute('dir', 'auto')
  expect((await end.boundingBox())?.y).toBe(before?.y)
  expect((await end.boundingBox())?.x).toBe(before?.x)
  expect((await card.boundingBox())?.width).toBe(wide?.width)
})

/** The page of the window, which is as tall as that ever gets (`place.rs` `TALLEST`), and on a low screen less. */
for (const height of [640, 460])
  test(`a long talk gives way to what stands under it, on a call too, ${height} tall`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 480, height })
    for (const state of ['long', 'call-long']) {
      await page.goto(`/?spot=${state}`)
      await page.waitForSelector('html[data-pressed]')
      await page.evaluate(() => document.documentElement.setAttribute('data-card', ''))
      const foot = await boxOf(page, '.lx-composer-foot')
      expect([state, foot.y + foot.height <= height]).toEqual([state, true])
      expect((await boxOf(page, '.lx-spot-head')).y).toBeGreaterThanOrEqual(0)
      expect((await boxOf(page, '.lx-scroller')).height).toBeGreaterThan(200)
    }
  })
