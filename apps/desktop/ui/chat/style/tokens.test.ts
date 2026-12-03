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
