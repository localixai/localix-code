/**
 * The editor's theme under the chat's tokens: the chat takes the editor's colours and faces, and
 * a high contrast theme draws the composer's edges itself, where the ui's own sheet has its
 * neutral ones.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const sheet = readFileSync(join(import.meta.dir, '..', 'src', 'editor-theme.css'), 'utf8')
  .replace(/\(\s+/g, '(')
  .replace(/,\s+/g, ', ')
  .replace(/\s+\)/g, ')')

test('the chat takes the editor theme’s colours and faces', () => {
  expect(sheet).toContain('--lx-fg: var(--vscode-foreground')
  expect(sheet).toContain('--lx-focus: var(--vscode-focusBorder')
  expect(sheet).toContain('--lx-font: var(--vscode-font-family')
  // Every token here falls back from the editor's variable, never a bare value first.
  const bare = sheet
    .split('\n')
    .filter((line) => /^\s*--lx-/.test(line))
    .filter((line) => !/^\s*--lx-[\w-]+:\s*(?:calc\()?var\(--vscode-/.test(line))
  expect(bare).toEqual([])
})

test('a high contrast theme draws the composer’s edges', () => {
  expect(sheet).toContain(
    '--lx-composer-border: var(--vscode-contrastBorder, var(--lx-field-border));',
  )
  expect(sheet).toContain(
    '--lx-composer-border-focus: var(--vscode-contrastActiveBorder, color-mix(in srgb, var(--lx-fg) 36%, transparent));',
  )
})

test('a chat in an editor tab sits on the editor’s ground', () => {
  expect(sheet).toContain("[data-place='editor']")
  expect(sheet).toContain('--lx-bg: var(--vscode-editor-background')
})
