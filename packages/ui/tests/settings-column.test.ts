/**
 * A Settings page is one column: every part of it starts where the page's head does, a third of
 * the spare room in from the list (`prefs.css`, `.lx-settings-page > :not(.lx-settings-back)`).
 * The column's start is each part's own `margin-inline-start` (`--lx-settings-start`), so a rule
 * that resets a part's margins whole takes the part out of the column: "No agent reports plan
 * usage." stood left of the page's title in a wide window (owner 2026-12-16). A rule that can
 * match a part of the page sets its inline margins only to the column's start, or leaves them.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const STYLES = join(import.meta.dir, '..', 'src', 'styles')

/** A selector that can match a direct child of the page: the page, then one compound. */
const A_PART = /^\.lx-settings-page\s*>?\s*[^\s>+~]+$/
/** The column's own rules, which set the start on purpose. */
const THE_COLUMN = /^\.lx-settings-page(:has\([^)]*\))?\s*>\s*:not\(\.lx-settings-back\)$/
/** An inline margin set to anything but the column's own start. */
const RESETS =
  /(^|[;{\s])(margin|margin-inline|margin-inline-start|margin-left)\s*:(?!\s*var\(--lx-settings-start\))/

/** Each rule of a sheet: its selectors and its body, comments left out. */
function rules(css: string): readonly (readonly [string[], string])[] {
  const plain = css.replaceAll(/\/\*[\s\S]*?\*\//g, '')
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
    (found) => [(found[1] ?? '').split(',').map((each) => each.trim()), found[2] ?? ''] as const,
  )
}

test('no rule takes a part of a Settings page out of its column', () => {
  const found: string[] = []
  for (const name of readdirSync(STYLES).filter((each) => each.endsWith('.css'))) {
    for (const [selectors, body] of rules(readFileSync(join(STYLES, name), 'utf8'))) {
      const parts = selectors.filter((each) => A_PART.test(each) && !THE_COLUMN.test(each))
      if (parts.length > 0 && RESETS.test(body)) found.push(`${name}: ${parts.join(', ')}`)
    }
  }
  expect(found).toEqual([])
})
