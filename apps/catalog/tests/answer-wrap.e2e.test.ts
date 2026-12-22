/**
 * A link to a file runs with its sentence: the full stop after it stays on its line, at every
 * width. Asked in WebKit, the Mac window's engine, which breaks a line after any box in it, even
 * before a full stop; Chromium never does.
 */
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

test.use({ browserName: 'webkit', channel: '' })

/** Files whose link and the mark after it stand on two lines. */
const parted = async (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('.lx-file-link')).flatMap((link) => {
      const walk = document.createTreeWalker(link.closest('p') ?? link, NodeFilter.SHOW_TEXT)
      let next = walk.nextNode()
      while (next !== null && !(link.compareDocumentPosition(next) & 4 && !link.contains(next)))
        next = walk.nextNode()
      if (next === null || !/^[.,;:)]/.test(next.textContent ?? '')) return []
      const mark = document.createRange()
      mark.setStart(next, 0)
      mark.setEnd(next, 1)
      const line = Array.from(link.getClientRects()).at(-1)
      const box = mark.getBoundingClientRect()
      return line !== undefined && box.top < line.bottom && box.bottom > line.top
        ? []
        : [link.textContent ?? '']
    }),
  )

test('a file’s link never leaves the mark after it on the next line', async ({ page }) => {
  await page.goto('/?story=pictures&appearance=dark')
  await page.locator('.lx-file-link').first().waitFor()
  const seen: string[] = []
  for (let width = 300; width <= 620; width += 4) {
    await page.setViewportSize({ width, height: 800 })
    for (const link of await parted(page)) seen.push(`${width}: ${link}`)
  }
  expect(seen).toEqual([])
})
