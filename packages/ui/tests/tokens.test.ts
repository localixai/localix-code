/**
 * S23: colours come from the editor's theme through `--lx-*` tokens. No hex, rgb or hsl colour
 * literal appears in the ui's sources outside `styles/tokens.css`.
 */
import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const SRC = join(import.meta.dir, '..', 'src')
const TOKENS = join('styles', 'tokens.css')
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

test('no colour literal outside the tokens file', () => {
  const found = files(SRC)
    .filter((path) => relative(SRC, path) !== TOKENS)
    .flatMap(literals)
  expect(found).toEqual([])
})

test('the tokens file maps colours to the theme', () => {
  const tokens = readFileSync(join(SRC, TOKENS), 'utf8')
  expect(tokens).toContain('var(--vscode-foreground')
  expect(tokens).toContain('var(--vscode-focusBorder')
  // Every colour token falls back from a theme variable, never a bare literal first.
  const bare = tokens.split('\n').filter((line) => /^\s*--lx-[\w-]+:\s*#/.test(line))
  expect(bare).toEqual([])
})

test("the composer has tokens of its own, the field's by default", () => {
  // A host may draw its composer unlike its other fields (the app's has no fill, as the window's
  // own composer had); where it sets nothing, the composer is the field it always was.
  const tokens = readFileSync(join(SRC, TOKENS), 'utf8')
  expect(tokens).toContain('--lx-composer-bg: var(--lx-field-bg);')
  expect(tokens).toContain('--lx-composer-border: var(--lx-field-border);')
  expect(tokens).toContain('--lx-composer-border-hover: var(--lx-composer-border);')
  expect(tokens).toContain('--lx-composer-border-focus: var(--lx-focus);')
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
