/**
 * The first frame of a glass window (the Mac app's: its shell tells the page `data-glass` before
 * it draws, `src-tauri/src/platform/macos/told.rs`): while the page's script and sheet are read,
 * the empty root lies clear over the material with the coat of the person's level, as the page's
 * own ground will (`packages/ui` `page.css`), never the solid ground of a browser's first frame,
 * which would show the window solid between the material and the app.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const here = import.meta.dir
const index = readFileSync(join(here, '../app/index.html'), 'utf8')
const firstPaint = readFileSync(join(here, '../preview/public/first-paint.js'), 'utf8')
const tokens = readFileSync(join(here, '../../../packages/ui-kit/src/styles/tokens.css'), 'utf8')

/** A coat's light and dark colours as tokens.css says them (`light-dark(<light>, <dark>)`). */
function coat(level: string): readonly [string, string] {
  const line = new RegExp(
    `--lx-coat-${level}:\\s*light-dark\\((rgb\\([^)]*\\)),\\s*(rgb\\([^)]*\\))\\)`,
  )
  const found = line.exec(tokens)
  if (!found?.[1] || !found[2]) throw new Error(`no coat ${level} in tokens.css`)
  return [found[1], found[2]]
}

test('a glass window first draws its empty root in the coat of each level, light and dark', () => {
  expect(index).toContain('html[data-glass]')
  for (const level of ['standard', 'low', 'high']) {
    const [light, dark] = coat(level)
    expect(index).toContain(light)
    expect(index).toContain(dark)
  }
})

test('the coat is not drawn where the window is solid: less transparency, contrast, full screen, Off', () => {
  expect(index).toContain(
    "html[data-glass]:not([data-reduced], [data-contrast], [data-full], [data-level='off'])",
  )
})

test("the person's level is on the root before the first frame, as their Appearance is", () => {
  expect(firstPaint).toContain('dataset.level')
  expect(firstPaint).toContain("'low'")
  expect(firstPaint).toContain("'off'")
})
