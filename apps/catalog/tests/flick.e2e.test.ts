/**
 * A quick flick on a busy phone: the page hears where the finger came down and where it left, and
 * none of the moves between, or only the last of them. Each sideways swipe takes it all the same: the drawer opens, its
 * pages turn, a page over the chat goes back.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

/** A finger down at `from` and lifted at `to`, past half the screen, with no move told, or its last. */
const flick = async (page: Page, from: number, to: number, moved: boolean) =>
  page.evaluate(
    ([start, end, last]) => {
      const target = document.elementFromPoint(start, 420)
      if (target === null) throw new Error('nothing under the finger')
      const finger = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: 420 })
      const told = { bubbles: true, cancelable: true }
      const down = finger(start)
      target.dispatchEvent(
        new TouchEvent('touchstart', { ...told, touches: [down], changedTouches: [down] }),
      )
      if (last) {
        const at = finger(end)
        target.dispatchEvent(
          new TouchEvent('touchmove', { ...told, touches: [at], changedTouches: [at] }),
        )
      }
      target.dispatchEvent(
        new TouchEvent('touchend', { ...told, touches: [], changedTouches: [finger(end)] }),
      )
    },
    [from, to, moved] as const,
  )

for (const [told, moved] of [
  ['no move told', false],
  ['only the last', true],
] as const)
  test(`the drawer opens, turns its pages and a page goes back, ${told}`, async ({ page }) => {
    await page.goto('/?window=chat&story=pictures&appearance=dark')
    await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
    const drawer = page.locator('.lx-nav-drawer[data-open]')

    await flick(page, 100, 360, moved)
    await expect(drawer).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Sessions' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await page.waitForTimeout(450)
    await flick(page, 330, 60, moved)
    await expect(page.getByRole('tab', { name: 'Files' })).toHaveAttribute('aria-selected', 'true')

    await page.waitForTimeout(450)
    await page.locator('.lx-nav-capsule').getByRole('button', { name: 'Settings' }).tap()
    await expect(page.locator('.lx-title-line .lx-line-name')).toHaveText('Settings')
    await page.waitForTimeout(450)
    await flick(page, 100, 360, moved)
    await expect(page.locator('.lx-layer-main')).toHaveCount(0)
    await expect(drawer).toHaveCount(0)
  })

test('the first screen, whose steps slide in, leaves a swipe across it to the drawer', async ({
  page,
}) => {
  await page.goto('/?control=phone-install&at=stopped')
  // A box that scrolls sideways keeps the swipes that start in it (`lib/swipe.ts`).
  await expect(page.locator('.lx-first')).toHaveCSS('overflow-x', 'hidden')
})
