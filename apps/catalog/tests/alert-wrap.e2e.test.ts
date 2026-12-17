/**
 * The line over the composer says all of itself in any width (TERM-150, found in VS Code's narrow
 * panel: "No coding agent runs o…" beside Add Agent…): its words wrap to as many lines as they
 * need, nothing of them scrolled away or faded, and its action and × stay whole inside the line,
 * after the words, at its end.
 */
import { expect, test } from '@playwright/test'

for (const width of [280, 420])
  test(`every line over the composer is whole at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/?control=alerts')
    await page.locator('.lx-alert').first().waitFor()
    const faults = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('.lx-alert')).flatMap((line) => {
        const said = line.textContent ?? ''
        const out: string[] = []
        const words = line.querySelector<HTMLElement>('.lx-alert-words')
        if (words === null) return [`${said}: no words`]
        if (words.scrollWidth > words.clientWidth + 1) out.push(`${said}: words run past the line`)
        if (getComputedStyle(words).maskImage !== 'none') out.push(`${said}: words faded`)
        const box = line.getBoundingClientRect()
        for (const control of Array.from(
          line.querySelectorAll<HTMLElement>(':scope > :is(button, a)'),
        )) {
          const at = control.getBoundingClientRect()
          if (at.right > box.right + 0.5 || at.left < words.getBoundingClientRect().right - 0.5)
            out.push(`${said}: ${control.textContent || 'a button'} out of its place`)
          if (control.scrollWidth > control.clientWidth + 1)
            out.push(`${said}: ${control.textContent} cut`)
        }
        return out
      }),
    )
    expect(faults).toEqual([])
  })
