/**
 * A question to who talks by voice: the microphone is open under it and says what to say, a key shuts
 * it and is the question's own, and the microphone stays there to be pressed. A pointer at rest answers nothing.
 */
import { expect, test } from '@playwright/test'

test('a question is listened to by itself, and answered by the keys as ever', async ({ page }) => {
  await page.goto('/?voice=permission')
  await expect(page.getByText('Say “yes”, “no” or “always”')).toBeVisible()
  const stop = page.getByRole('button', { name: 'Stop Listening' })
  await expect(stop).toBeVisible()
  // A key in a question's first moment was meant for something else.
  await page.waitForTimeout(700)
  await page.keyboard.press('ArrowDown')
  await expect(stop).toHaveCount(0)
  await expect(page.locator('.lx-choice[data-marked]')).toContainText('allow reading')
  await expect(page.getByRole('button', { name: 'Speak' })).toBeVisible()
})

test('a question asked over other apps is listened to with no window open', async ({ page }) => {
  await page.goto('/?spot=works-asks-aloud')
  await expect(page.getByText('Say “yes” or “no”')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Stop Listening' })).toBeVisible()
})

test('a question that comes up under a pointer at rest is not answered by it', async ({ page }) => {
  await page.goto('/?voice=permission')
  const last = await page.locator('.lx-choice').last().boundingBox()
  if (last === null) throw new Error('no answer is drawn')
  const [x, y] = [last.x + 40, last.y + last.height / 2]
  // A pointer's first event tells no way it has come.
  await page.mouse.move(x - 5, y)
  await page.mouse.move(x, y)
  const marked = page.locator('.lx-choice[data-marked]')
  await expect(marked).toContainText('No')
  // Come anew, with the hand where it was.
  await page.reload()
  await expect(marked).toContainText('Yes')
  await page.mouse.move(x + 5, y)
  await page.mouse.move(x + 9, y)
  await expect(marked).toContainText('No')
})
