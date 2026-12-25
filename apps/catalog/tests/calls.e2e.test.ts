/**
 * A step opened on a phone (docs/ui.md, "What is long keeps to a few lines"): a long command keeps
 * to three lines and its output to ten, nothing scrolls inside the chat until the whole is asked
 * for, and what a step holds starts under the step's own words.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 411, height: 914 }, hasTouch: true, isMobile: true })

/** The turn's calls unfolded, and the `at`th opened. */
async function opened(page: Page, at: number) {
  await page.goto('/?window=chat&story=calls&appearance=dark')
  await page.locator('.lx-activity-line').first().click()
  const step = page.locator('.lx-activity-steps > li').nth(at)
  await step.locator('.lx-fold-line').click()
  await expect(step.locator('.lx-tool-body')).toBeVisible()
  return step
}

const lines = (part: Element): number =>
  part.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(part).lineHeight)

const scrolls = (part: Element): boolean =>
  ['auto', 'scroll'].includes(getComputedStyle(part).overflowY)

test('a long command and its output keep to a few lines until asked for whole', async ({
  page,
}) => {
  const step = await opened(page, 0)
  const [command, output] = [
    step.locator('.lx-clip-part').first(),
    step.locator('.lx-clip-part').last(),
  ]
  expect(await command.evaluate(lines)).toBeCloseTo(3, 1)
  expect(await output.evaluate(lines)).toBeCloseTo(10, 1)
  expect(await output.evaluate(scrolls)).toBe(false)
  // What printed last is what is in sight.
  await expect(output.getByText('/tmp/spell/train_web.json')).toBeInViewport()

  await step.getByRole('button', { name: 'Show all 22 lines' }).tap()
  expect(await command.evaluate(lines)).toBeGreaterThan(8)
  expect(await output.evaluate(scrolls)).toBe(true)
  await step.getByRole('button', { name: 'Show less' }).tap()
  expect(await command.evaluate(lines)).toBeCloseTo(3, 1)
})

test('what a step holds starts under its words, whatever its kind', async ({ page }) => {
  for (const at of [0, 1, 2, 3, 5]) {
    const step = await opened(page, at)
    const words = await step.locator('.lx-tool-title').boundingBox()
    const held = await step.locator('.lx-tool-body > *').first().boundingBox()
    expect(Math.abs((words?.x ?? 0) - (held?.x ?? -9)), `step ${at}`).toBeLessThanOrEqual(1)
  }
})

/** Where `part` stands on the screen, once what opens or folds has come to rest. */
async function place(page: Page, part: ReturnType<Page['locator']>): Promise<number> {
  await page.evaluate(async () => {
    const running = document.getAnimations().filter((one) => one instanceof CSSTransition)
    await Promise.allSettled(running.map(async (one) => one.finished))
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
  return (await part.boundingBox())?.y ?? Number.NaN
}

test('what was pressed stays under the finger as it opens and folds', async ({ page }) => {
  // A chat longer than its window: a shorter one stands at the foot and takes the room over it.
  await page.setViewportSize({ width: 411, height: 700 })
  await page.goto('/?window=chat&story=calls&appearance=dark')
  const chain = page.locator('.lx-activity-line').first()
  await chain.tap()
  await place(page, chain)
  const step = page.locator('.lx-activity-steps > li').nth(1)
  const line = step.locator('.lx-fold-line')
  const at = await place(page, line)
  await line.tap()
  expect(Math.abs((await place(page, line)) - at)).toBeLessThanOrEqual(1)

  // Asked for whole, a file goes on from where it was being read, its first lines in their place.
  const code = step.locator('.lx-codeview')
  const from = await place(page, code)
  await step.getByRole('button', { name: /^Show all/ }).tap()
  expect(Math.abs((await place(page, code)) - from)).toBeLessThanOrEqual(1)

  await line.tap()
  expect(Math.abs((await place(page, line)) - at)).toBeLessThanOrEqual(1)
})
