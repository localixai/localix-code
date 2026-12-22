/**
 * A swipe to the right across a phone's page over the chat is the page's Back (docs/windows.md,
 * "A phone's map of places"): Plan Usage opened from the chat's ring goes straight back to the
 * chat, a section opened from Settings' list goes back to the list and the list to the chat, a
 * short swipe leaves the page where it is, and none of them opens the drawer. While the finger
 * is down, what Back leads to shows from under the page.
 */
import type { CDPSession, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 })

type Touch = (
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  x: number,
  y: number,
) => Promise<unknown>

const toucher =
  (cdp: CDPSession): Touch =>
  (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 4, radiusY: 4 }],
    })

/** A finger from `from` to `to` across the middle of the screen, `held` run half way. */
async function swipe(
  page: Page,
  touch: Touch,
  way: { readonly from: number; readonly to: number },
  held = async () => {},
) {
  const { from, to } = way
  await touch('touchStart', from, 450)
  for (let step = 1; step <= 10; step += 1) {
    await touch('touchMove', from + ((to - from) * step) / 10, 450 + step)
    await page.waitForTimeout(16)
    if (step === 5) await held()
  }
  await touch('touchEnd', to, 460)
}

test('a swipe to the right takes a page back where it came from, never to the drawer', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const touch = toucher(await page.context().newCDPSession(page))
  const title = page.locator('.lx-title-line .lx-line-name')
  const layer = page.locator('.lx-layer-main')
  const drawer = page.locator('.lx-nav-drawer[data-open]')
  await page.goto('/')
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible({
    timeout: 20000,
  })
  // The ring comes with the chat's first figure.
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill('usage')
  await page.getByRole('button', { name: /^Send/ }).click()
  // Plan Usage from the chat's ring: the chat shows under it mid-swipe, then it is the chat.
  await page.locator('.lx-usage-button').tap()
  await page.getByText('Plan Usage', { exact: true }).first().tap()
  await expect(title).toHaveText('Plan Usage')
  await swipe(page, touch, { from: 100, to: 330 }, async () => {
    const box = await page.locator('.lx-composer').first().boundingBox()
    expect(box?.width ?? 0).toBeGreaterThan(0)
  })
  await expect(layer).toHaveCount(0)
  await expect(drawer).toHaveCount(0)
  // A short swipe leaves the page as it was.
  await page.locator('.lx-usage-button').tap()
  await page.getByText('Plan Usage', { exact: true }).first().tap()
  await swipe(page, touch, { from: 100, to: 160 })
  await expect(title).toHaveText('Plan Usage')
  await expect(layer).toHaveCSS('transform', 'none')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  // Settings from the drawer, a section from its list: back to the list, then the chat.
  await page.getByRole('button', { name: 'Show the sidebar', exact: true }).click()
  await page.locator('.lx-nav-capsule').getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: /^Appearance/ }).click()
  await expect(title).toHaveText('Appearance')
  await swipe(page, touch, { from: 100, to: 330 }, async () => {
    await expect(page.locator('.lx-settings-nav')).toBeVisible()
  })
  await expect(title).toHaveText('Settings')
  await swipe(page, touch, { from: 100, to: 330 })
  await expect(layer).toHaveCount(0)
  await expect(drawer).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Message', exact: true })).toBeVisible()
})
