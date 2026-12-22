/**
 * What an answer shows and names: a picture is drawn, or its own words lead to it (never the
 * browser's mark for a broken one), and a link to a file opens by the keyboard too. How such a link
 * runs with its sentence is `answer-wrap.e2e.test.ts`.
 */
import { expect, test } from '@playwright/test'

const DOT = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

test('a picture that does not come leaves its words as a link', async ({ page }) => {
  await page.route('https://pictures.invalid/**', (route) => route.abort())
  await page.goto('/?story=pictures&appearance=dark')
  const answer = page.locator('.lx-markdown').last()
  await expect(answer.getByRole('link', { name: 'The picker before' })).toHaveAttribute(
    'href',
    'https://pictures.invalid/picker-before.png',
  )
  await expect(answer.getByRole('link', { name: 'The model picker on the phone' })).toBeVisible()
  await expect(answer.locator('img')).toHaveCount(0)
  // They stand at the text's edge, as the words around them do.
  const edges = await answer.evaluate((words) =>
    Array.from(words.querySelectorAll('p, .fd-figure'), (each) => {
      const run = document.createRange()
      run.selectNodeContents(each)
      return Math.round(run.getClientRects()[0]?.left ?? 0)
    }),
  )
  expect(new Set(edges).size).toBe(1)
})

test('a picture that comes is drawn', async ({ page }) => {
  await page.route('https://pictures.invalid/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: DOT }),
  )
  await page.goto('/?story=pictures&appearance=dark')
  await expect(page.getByRole('img', { name: 'The picker before' })).toBeVisible()
})

test('a file’s link opens by Return as by a click', async ({ page }) => {
  await page.goto('/?story=pictures&appearance=dark')
  const link = page.getByRole('link', { name: 'the new build' })
  await link.evaluate((at) => {
    at.addEventListener('click', () => at.setAttribute('data-opened', ''))
  })
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(link).toHaveAttribute('data-opened', '')
})
