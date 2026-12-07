//! The chat's composer in the window's look: no fill, on the window's material, its border the
//! window's surface edge that pointing and the keyboard's focus darken, as the window's own
//! composer was before the chat was the shared one.
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const tokens = readFileSync(join(import.meta.dir, 'tokens.css'), 'utf8')

test('the composer has no fill and the surface edges of the window', () => {
  expect(tokens).toContain('--lx-composer-bg: transparent;')
  expect(tokens).toContain('--lx-composer-border: var(--surface-edge);')
  expect(tokens).toContain('--lx-composer-border-hover: var(--surface-hover);')
  expect(tokens).toContain('--lx-composer-border-focus: var(--surface-focus);')
})

test("the window's other fields keep their fill", () => {
  expect(tokens).toContain('--lx-field-bg: var(--ov-1);')
})

test("every code hue the shared chat reads is the window's, in light and in dark", () => {
  const shared = readFileSync(
    join(import.meta.dir, '../../../../../packages/ui/src/styles/tokens.css'),
    'utf8',
  )
  const names = [...shared.matchAll(/(--lx-code-[a-z]+):/g)].map((m) => m[1])
  expect(names.length).toBeGreaterThan(5)
  for (const name of new Set(names))
    expect(tokens).toMatch(new RegExp(`${name}: (var|light-dark)\\(`))
})

test("what floats over the chat stands on the window's glass, framed like the composer", () => {
  const glass = tokens.slice(tokens.indexOf('html[data-glass]:not([data-reduced])'))
  expect(glass).toContain('--lx-popover-bg: var(--glass-tone);')
  expect(glass).toContain('--lx-suggest-bg: var(--glass-tone);')
  expect(glass).toContain('--lx-popover-border: var(--surface-edge);')
  expect(glass).toContain('--lx-suggest-border: var(--surface-edge);')
  const page = readFileSync(join(import.meta.dir, 'page.css'), 'utf8')
  expect(page).toMatch(
    /html\[data-glass\]:not\(\[data-reduced\]\) :is\(\.lx-popover, \.lx-drawer, \.lx-sw, \.lx-drop-note, \.lx-jump\) \{[^}]*backdrop-filter: var\(--glass-blur\)/,
  )
  // The `/` and `@` list is the window's own, in the interface's face: a token, not a rule.
  expect(tokens).toContain('--lx-suggest-font: var(--lx-font);')
  expect(page).not.toContain('.lx-sw {')
})
