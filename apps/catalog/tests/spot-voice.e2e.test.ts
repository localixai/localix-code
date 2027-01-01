/**
 * Speaking in the window over other apps, as it is drawn: the line under the field keeps its height
 * whatever stands at its end, the words are read over before they go, and the question of a language
 * is the window itself.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 680, height: 800 } })

const boxOf = async (page: Page, selector: string) => {
  const box = await page.locator(selector).boundingBox()
  if (box === null) throw new Error(`${selector} is not drawn`)
  return box
}

test('the microphone, the check and Send take one place, and the window stays as high', async ({
  page,
}) => {
  await page.goto('/?spot=fresh')
  await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
  const [quiet, speak] = [await boxOf(page, '.lx-spot'), await boxOf(page, '[aria-label="Speak"]')]
  await page.goto('/?spot=listens')
  await expect(page.getByRole('button', { name: 'Done (Enter)' })).toBeVisible()
  expect(await boxOf(page, '.lx-spot')).toEqual(quiet)
  expect(await boxOf(page, '.lx-send')).toEqual(speak)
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
  await expect(page.locator('.lx-composer-input')).toBeVisible()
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

/** What is seen of a mark of the shelf: its button has no size of its own. */
const markOf = (page: Page, name: RegExp) =>
  page.locator('.lx-shelf').getByRole('button', { name }).locator('.lx-shelf-mark')

test('a call is a bar that says what is said, opens to its own buttons, and has its chat a press away', async ({
  page,
}) => {
  await page.goto('/?spot=call-answers')
  await page.waitForSelector('html[data-pressed]')
  const shelf = page.getByRole('navigation', { name: 'Sessions' })
  await expect(page.locator('.lx-shelf-caption')).toHaveText(
    'The cart is mended. Shall I run its tests?',
  )
  await expect(page.locator('.lx-composer')).toBeHidden()
  const { x = 0, y = 0, width = 0, height = 0 } = (await shelf.boundingBox()) ?? {}
  await page.mouse.move(x + width - 8, y + height / 2)
  await expect(shelf).toHaveAttribute('data-stage', 'marks')
  await markOf(page, /^Hold/).click()
  await markOf(page, /^Go On/).click()
  // The voice leads to the session, which has the call in it.
  await page.locator('.lx-shelf-mark').first().click()
  await expect(page.locator('.lx-composer')).toBeVisible()
  const call = page.getByRole('group', { name: 'Call' })
  await call.getByRole('button', { name: 'Hold the Call' }).click()
  await expect(call).toContainText('On hold')
  await page.getByRole('button', { name: 'Fold' }).click()
  await expect(page.locator('.lx-composer')).toBeHidden()
  await expect(page.locator('.lx-shelf-live')).toHaveCount(1)
  await page.mouse.move(4, 4)
  await expect(shelf).toHaveAttribute('data-stage', 'rest')
  await page.mouse.move(x + width - 8, y + height / 2)
  await expect(shelf).toHaveAttribute('data-stage', 'marks')
  await markOf(page, /^(Hang Up|End)/).click()
  await expect(page.locator('.lx-shelf-live')).toHaveCount(0)
})

test('what is heard on a call is read beside its bar', async ({ page }) => {
  await page.goto('/?spot=call-hears')
  await expect(page.locator('.lx-shelf-caption')).toContainText('queue', { timeout: 15_000 })
  await expect(page.locator('.lx-composer')).toBeHidden()
})

/** The strip the window has, on a low screen too. */
for (const height of [800, 460])
  test(`a long talk gives way to what stands under it, on a call too, ${height} tall`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 680, height })
    for (const state of ['long', 'call-long']) {
      await page.goto(`/?spot=${state}`)
      await page.waitForSelector('html[data-pressed]')
      const foot = await boxOf(page, '.lx-composer-foot')
      expect([state, foot.y + foot.height <= height]).toEqual([state, true])
      expect((await boxOf(page, '.lx-spot-head')).y).toBeGreaterThanOrEqual(0)
      expect((await boxOf(page, '.lx-scroller')).height).toBeGreaterThan(120)
    }
  })
