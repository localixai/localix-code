/**
 * A terminal's picture for the agent, in a real browser: the terminal as the page draws it,
 * painted and encoded as JPEG (`terminalShot`), its long side at most 1280 px, in the page's
 * colours with the program's colours in it.
 */
import { writeFileSync } from 'node:fs'

import { expect, test } from '@playwright/test'

test('a drawn terminal is pictured as JPEG, as drawn', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 })
  await page.goto('/?terminal=running')
  await expect(page.locator('.lx-signin-screen')).toBeVisible()
  const shot = await page.evaluate(async () => {
    const take = (
      window as unknown as { catalogShot: () => Promise<{ data: string; mimeType: string } | null> }
    ).catalogShot
    const got = await take()
    if (got === null) return null
    const bytes = Uint8Array.from(atob(got.data), (c) => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: got.mimeType }))
    const canvas = new OffscreenCanvas(image.width, image.height)
    const g = canvas.getContext('2d')
    g?.drawImage(image, 0, 0)
    const pixels = g?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray()
    const colours = new Set<number>()
    for (let at = 0; at < pixels.length; at += 4 * 97) {
      colours.add(
        ((pixels[at] ?? 0) >> 4) * 256 +
          ((pixels[at + 1] ?? 0) >> 4) * 16 +
          ((pixels[at + 2] ?? 0) >> 4),
      )
    }
    return { ...got, width: image.width, height: image.height, colours: colours.size }
  })
  expect(shot).not.toBeNull()
  if (shot === null) return
  if (process.env['SHOT_OUT'])
    writeFileSync(process.env['SHOT_OUT'], Buffer.from(shot.data, 'base64'))
  expect(shot.mimeType).toBe('image/jpeg')
  expect(Math.max(shot.width, shot.height)).toBeLessThanOrEqual(1280)
  expect(shot.width).toBeGreaterThan(200)
  // The ground, the text and the program's colours: more than a blank picture has.
  expect(shot.colours).toBeGreaterThan(4)
})
