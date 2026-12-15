/**
 * S23: colours come from the host's theme through `--lx-*` tokens. No hex, rgb or hsl colour
 * literal appears in the ui's sources: the tokens are the kit's (`@localix-code/ui-kit`'s
 * `tokens.css`, held by its own test), and no sheet of the ui names a host's theme.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dir, '..', 'src')
/** The kit's tokens sheet, as the ui takes it. */
const TOKENS = Bun.resolveSync('@localix-code/ui-kit/tokens.css', import.meta.dir)
const COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? files(path) : [path]
  })
}

/** Lines that name a colour, as `file:line`, comments included (a comment is copied into code). */
function literals(path: string): string[] {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line, index) => (COLOUR.test(line) ? [`${relative(SRC, path)}:${index + 1}`] : []))
}

test('no colour literal in the ui: every colour is a token of the kit', () => {
  const found = files(SRC).flatMap(literals)
  expect(found).toEqual([])
})

test('the tokens name no host: the editor and the window put their themes over them', () => {
  const sheets = files(SRC).filter((path) => path.endsWith('.css'))
  const named = sheets.flatMap((path) =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        /--vscode-|var\(--(?:ground|ink|ov-\d|line)\b/.test(line)
          ? [`${relative(SRC, path)}:${index + 1}`]
          : [],
      ),
  )
  expect(named).toEqual([])
})

test('the composer stands on its panel with no fill, its edge darkening as it is used', () => {
  // A grey field over the chat stood out more than anything in it: the composer is the panel's
  // ground, its edge the field's, a little darker when pointed at and more when typed in. (A high
  // contrast theme drawing both edges itself is the editor's page's: its own test.)
  // The formatter wraps a long value, so the sheet is read with its whitespace folded.
  const tokens = readFileSync(TOKENS, 'utf8')
    .replace(/\(\s+/g, '(')
    .replace(/,\s+/g, ', ')
    .replace(/\s+\)/g, ')')
  expect(tokens).toContain('--lx-composer-bg: transparent;')
  expect(tokens).toContain('--lx-composer-border: var(--lx-field-border);')
  expect(tokens).toContain(
    '--lx-composer-border-hover: color-mix(in srgb, var(--lx-fg) 23%, transparent);',
  )
  expect(tokens).toContain(
    '--lx-composer-border-focus: color-mix(in srgb, var(--lx-fg) 36%, transparent);',
  )
  const composer = readFileSync(join(SRC, 'styles', 'composer.css'), 'utf8')
  const frame = composer.slice(
    composer.indexOf('.lx-composer {'),
    composer.indexOf('.lx-composer-input {'),
  )
  expect(frame).toContain('border: 1px solid var(--lx-composer-border);')
  expect(frame).toContain('background: var(--lx-composer-bg);')
  expect(frame).toContain('border-color: var(--lx-composer-border-hover);')
  expect(frame).toContain('border-color: var(--lx-composer-border-focus);')
})
