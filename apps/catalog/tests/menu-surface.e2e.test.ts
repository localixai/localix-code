/**
 * A menu's surface hides what is under it (AGENTS.md, "What is under an overlay is out of reach";
 * owner 2026-12-17: on a phone's browser the mode menu let the limit's line and the Git chips read
 * through its rows as one text). Each menu of the composer is opened over the line and the chips,
 * and its box (inside its rounded corners) is drawn twice: with the page under it, and with all
 * of the page but the menu hidden. The two must be the same picture with no backdrop blur drawn,
 * as the phone's browser drew none: a surface that relies on a blur to hide the page fails.
 */
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

/** The composer's menus that float, by the name of the button that opens each (the model
 *  picker is a sheet of its own ground in a narrow window). */
const MENUS = ['Set how the agent works', 'Add to the message']

/** How many pixels of two pictures of one size differ by more than a trace. */
async function differing(page: Page, one: Buffer, two: Buffer): Promise<number> {
  return page.evaluate(
    async (sources) => {
      const [x, y] = await Promise.all(
        sources.map(async (data) => {
          const picture = await createImageBitmap(await (await fetch(data)).blob())
          const canvas = new OffscreenCanvas(picture.width, picture.height)
          const pen = canvas.getContext('2d')
          if (pen === null) throw new Error('no canvas')
          pen.drawImage(picture, 0, 0)
          return pen.getImageData(0, 0, picture.width, picture.height).data
        }),
      )
      if (x === undefined || y === undefined) return Number.POSITIVE_INFINITY
      let count = 0
      for (let at = 0; at < x.length; at += 4)
        if (
          [0, 1, 2].some((channel) => Math.abs((x[at + channel] ?? 0) - (y[at + channel] ?? 0)) > 2)
        )
          count++
      return count
    },
    [one, two].map((each) => `data:image/png;base64,${each.toString('base64')}`),
  )
}

for (const menu of MENUS)
  test(`the ${menu} menu hides what is under it`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?story=usage-warning&appearance=dark')
    await page.locator('.lx-alert').waitFor()
    // As on the phone's browser, which drew no blur behind the menu.
    await page.addStyleTag({
      content: '* { backdrop-filter: none !important; -webkit-backdrop-filter: none !important }',
    })
    await page
      .getByRole('button', { name: new RegExp(`^${menu}`) })
      .first()
      .click()
    const panel = page.locator('.lx-popover').last()
    await panel.waitFor()
    await page.waitForTimeout(400)
    const box = await panel.boundingBox()
    if (box === null) throw new Error(`${menu}: no panel`)
    // Inside the panel's corners, where the page beside its rounding is not the panel's.
    const corner = 12
    const clip = {
      x: box.x + corner,
      y: box.y + corner,
      width: box.width - 2 * corner,
      height: box.height - 2 * corner,
    }
    const over = await page.screenshot({ clip })
    await page.addStyleTag({
      content: '.lx-session { visibility: hidden } .lx-popover { visibility: visible }',
    })
    const bare = await page.screenshot({ clip })
    // A knob's edge may land a part of a pixel apart between two pictures; a line of words
    // read through the panel is hundreds of pixels.
    expect(await differing(page, over, bare), `${menu}: the page shows through it`).toBeLessThan(40)
  })
