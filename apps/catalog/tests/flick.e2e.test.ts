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

test('the drawer under a finger plays nothing of its own, and is given back as it is let go', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/?window=chat&story=pictures&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  const finger = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    finger.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: 420 }],
    })
  await touch('touchStart', 100)
  for (const x of [120, 150, 190, 220]) await touch('touchMove', x)

  const sheet = page.locator('.lx-nav-drawer')
  const chat = page.locator('.lx-nav-drawer + *')
  await expect(sheet).toHaveCSS('visibility', 'visible')
  for (const layer of [sheet, chat]) {
    await expect(layer).toHaveCSS('animation-name', 'none')
    await expect(layer).toHaveCSS('transition-property', 'none')
  }
  await expect(chat).toHaveCSS('transform', /^matrix\(1, 0, 0, 1, \d+, 0\)$/)

  for (const x of [280, 340]) await touch('touchMove', x)
  await touch('touchEnd')
  await expect(sheet).toHaveAttribute('data-open', 'true')
  for (const layer of [sheet, chat]) {
    await expect(layer).not.toHaveAttribute('data-pulled')
    await expect(layer).not.toHaveAttribute('data-still')
    expect(await layer.evaluate((node: HTMLElement) => node.style.length)).toBe(0)
  }
})

test('a sheet and its veil, which lie on the document, can be held still too', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/?window=chat&story=pictures&appearance=dark')
  await page.locator('html[data-pressed]').waitFor({ state: 'attached' })
  await page.getByRole('button', { name: 'Add' }).first().tap()
  for (const layer of [page.locator('[data-vaul-drawer]'), page.locator('.lx-drawer-veil')]) {
    await layer.evaluate((node: HTMLElement) => {
      node.style.transition = 'opacity 1s'
      node.setAttribute('data-still', '')
    })
    await expect(layer).toHaveCSS('transition-property', 'none')
  }
})

test('the first screen, whose steps slide in, leaves a swipe across it to the drawer', async ({
  page,
}) => {
  await page.goto('/?control=phone-install&at=stopped')
  // A box that scrolls sideways keeps the swipes that start in it (`lib/swipe.ts`).
  await expect(page.locator('.lx-first')).toHaveCSS('overflow-x', 'hidden')
})
