/**
 * A button is never a hue and never bold, in every product of the repository (owner, 2026-12-09:
 * a blue, heavy Next "must never be, anywhere"). The primary is the text's own colour with the
 * ground on it (`--lx-ink`, the app's `--accent`, which is the text's colour); no stylesheet reads
 * a host's button colour (an editor theme's blue), and no rule that draws a button sets a weight
 * above the text's. The stylesheets are read as written, so a new sheet or a new button is held
 * by the same rule the day it lands.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..', '..')
const PLACES = [
  'packages/ui/src',
  'apps/vscode/page/src',
  'apps/mobile/src',
  'apps/chrome/src',
  'apps/desktop/ui',
  'apps/desktop/src/browser',
]
/** The dev page's stand-in editor themes write VS Code's own colours; nothing reads them. */
const STAND_IN = 'apps/vscode/page/src/dev/themes.css'

function sheets(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name === 'dist') return []
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sheets(path)
    return /\.(css|html)$/.test(entry.name) ? [path] : []
  })
}

const ALL = PLACES.flatMap((place) => sheets(join(ROOT, place)))
  .map((path) => relative(ROOT, path))
  .filter((path) => path !== STAND_IN && !path.endsWith('.template.html'))

/** Each rule of a sheet: its selector and its body, comments out. */
function rules(text: string): { readonly selector: string; readonly body: string }[] {
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: { selector: string; body: string }[] = []
  const rule = /([^{}]+)\{([^{}]*)\}/g
  for (let hit = rule.exec(bare); hit !== null; hit = rule.exec(bare)) {
    found.push({ selector: (hit[1] ?? '').trim(), body: hit[2] ?? '' })
  }
  return found
}

/** A selector that draws a button: the ui's, the app's push button, the phone's primaries. */
const BUTTON = /(?:^|[\s.,(:])(?:button\b|btn\b|[a-z-]*-button\b|[a-z-]*-primary\b)/
const HEAVY = /font-weight:\s*(?:[6-9]00|bold|bolder)/
const HUE = /background(?:-color)?:[^;]*(?:#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch)\(|--vscode-)/i

test("no stylesheet takes a host's button colour, and the ui has no token for one", () => {
  const readers = ALL.filter((path) =>
    /var\(--vscode-button|--lx-button-(?:bg|fg|hover)/.test(readFileSync(join(ROOT, path), 'utf8')),
  )
  expect(readers).toEqual([])
})

test('no rule that draws a button is bold or filled with a hue', () => {
  const wrong: string[] = []
  for (const path of ALL) {
    for (const { selector, body } of rules(readFileSync(join(ROOT, path), 'utf8'))) {
      if (!BUTTON.test(selector)) continue
      if (HEAVY.test(body)) wrong.push(`${path}: ${selector}: bold`)
      if (HUE.test(body)) wrong.push(`${path}: ${selector}: a hue`)
    }
  }
  expect(wrong).toEqual([])
})

test('the phone kit draws its buttons at the weight of the text around them', () => {
  const kit = readFileSync(join(ROOT, 'apps/mobile/src/kit/shared/ui/button-variants.ts'), 'utf8')
  expect(kit).not.toMatch(/font-(?:semibold|bold|extrabold|black)/)
})
