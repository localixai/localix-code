/**
 * The line over the composer is one line in any width (AGENTS.md, "Laying a thing out": a row
 * that holds more than fits scrolls sideways and never wraps; owner 2026-12-17, the limit's line
 * on a phone came out in two). Its words are one line that scrolls sideways (`.lx-across`): never
 * wrapped, never cut with an ellipsis, the edge with more past it faded and only that one; its
 * action and × stay whole inside the line, after the words, at its end, and never scroll away.
 */
import { expect, test } from '@playwright/test'

/** What one line shows, measured in the page. */
interface Said {
  readonly said: string
  /** How many rows its words stand on. */
  readonly rows: number
  /** The words cut or wrapped inside their own part. */
  readonly cut: readonly string[]
  readonly more: boolean
  readonly scrolls: boolean
  readonly faded: boolean
  /** The action and ×: their words, whether they stand after the words inside the line, whole. */
  readonly acts: readonly {
    readonly name: string
    readonly placed: boolean
    readonly whole: boolean
  }[]
}

function faultsOf(line: Said): string[] {
  const out: string[] = []
  if (line.rows > 1) out.push(`${line.said}: words wrapped under each other`)
  for (const part of line.cut) out.push(`${line.said}: "${part}" wrapped or cut`)
  if (line.more && !line.scrolls) out.push(`${line.said}: longer than the line, no scroll`)
  if (line.more !== line.faded)
    out.push(`${line.said}: ${line.more ? 'more past its end, no fade' : 'faded, nothing past it'}`)
  for (const act of line.acts) {
    if (!act.placed) out.push(`${line.said}: ${act.name} out of its place`)
    if (!act.whole) out.push(`${line.said}: ${act.name} cut`)
  }
  return out
}

for (const width of [280, 420])
  test(`every line over the composer is one line at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/?control=alerts')
    await page.locator('.lx-alert').first().waitFor()
    const lines: Said[] = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('.lx-alert')).map((line) => {
        const words = line.querySelector<HTMLElement>('.lx-alert-words') ?? line
        const parts = Array.from(words.children) as HTMLElement[]
        const box = line.getBoundingClientRect()
        const end = words.getBoundingClientRect().right
        const style = getComputedStyle(words)
        return {
          said: line.textContent ?? '',
          rows: new Set(parts.map((part) => Math.round(part.getBoundingClientRect().top))).size,
          cut: parts
            .filter(
              (part) => part.getClientRects().length > 1 || part.scrollWidth > part.clientWidth + 1,
            )
            .map((part) => part.textContent ?? ''),
          more: words.scrollWidth > words.clientWidth + 1,
          scrolls: style.overflowX === 'auto' && style.whiteSpace === 'nowrap',
          faded: style.maskImage !== 'none',
          acts: Array.from(line.querySelectorAll<HTMLElement>(':scope > :is(button, a)')).map(
            (act) => ({
              name: act.textContent || 'a button',
              placed:
                act.getBoundingClientRect().right <= box.right + 0.5 &&
                act.getBoundingClientRect().left >= end - 0.5,
              whole: act.scrollWidth <= act.clientWidth + 1,
            }),
          ),
        }
      }),
    )
    expect(lines.flatMap(faultsOf)).toEqual([])
  })
