/**
 * A question on a call: the microphone is open under it and says what to say, and the keys are the question's own. A
 * pointer at rest answers nothing.
 */
import { expect, test } from '@playwright/test'

test('on a call a question is listened to by itself, and answered by the keys as ever', async ({
  page,
}) => {
  await page.goto('/?voice=permission')
  await expect(page.getByText('Say “yes”, “no” or “always”')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Call' })).toContainText('On a call')
  // A key in a question's first moment was meant for something else.
  await page.waitForTimeout(700)
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.lx-choice[data-marked]')).toContainText('allow reading')
  await page.getByRole('button', { name: 'Hold the Call' }).click()
  await expect(page.getByText('Say “yes”, “no” or “always”')).toHaveCount(0)
  await page.getByRole('button', { name: 'Go On' }).click()
  await expect(page.getByText('Say “yes”, “no” or “always”')).toBeVisible()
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
