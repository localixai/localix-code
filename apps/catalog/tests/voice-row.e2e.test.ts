/**
 * The line under a message's field, as a voice begins and ends: the call and the microphone, the check that ends the voice and
 * Send are of one size and in one place, so the chat over them never moves.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const boxOf = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox()
  if (box === null) throw new Error(`${selector} is not drawn`)
  return box
}
const SPEAK = '.lx-composer-foot [aria-label="Speak"]'

test('the field is as high while a voice is heard, and the check stands where the microphone does', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 })
  await page.goto('/?voice=speak')
  await expect(page.locator('.lx-voice-words')).toContainText('queue', { timeout: 15_000 })
  const [spoken, check] = [await boxOf(page, '.lx-composer'), await boxOf(page, '.lx-send')]
  await page.keyboard.press('Escape')
  await expect(page.locator(SPEAK)).toBeVisible()
  expect(await boxOf(page, '.lx-composer')).toEqual(spoken)
  expect(await boxOf(page, SPEAK)).toEqual(check)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true })

  test('the microphone ends the line where Send does, as far from its edge as the + from the other', async ({
    page,
  }) => {
    await page.goto('/?window=chat&hears')
    await page.locator('.lx-composer-input').first().click()
    const [field, speak] = [await boxOf(page, '.lx-composer'), await boxOf(page, SPEAK)]
    const glyph = await boxOf(page, `${SPEAK} .lx-icon`)
    const add = await boxOf(page, '.lx-composer-foot [aria-label="Add to the message"] .lx-icon')
    const [left, right] = [add.x - field.x, field.x + field.width - glyph.x - glyph.width]
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1)
    await page.keyboard.insertText('Look at the queue')
    await expect(page.getByRole('button', { name: 'Send' })).toBeVisible()
    expect(await boxOf(page, '.lx-composer')).toEqual(field)
    expect(await boxOf(page, '.lx-send')).toEqual(speak)
    // The model it writes to is still read whole.
    const chip = page.locator('.lx-composer-foot .lx-model-short')
    expect(await chip.evaluate((it) => it.scrollWidth - it.clientWidth)).toBeLessThanOrEqual(0)
  })
})
