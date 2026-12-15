/**
 * A diff in the chat keeps to its short box; a diff that is a document of its own (a tab, the
 * phone's sheet) shows its whole length, scrolled by the document, never a box inside it.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'

import type { DiffFile } from '@localix-code/contracts'

import { DiffHunks } from '../src/files/diff-hunks.tsx'

const file = {
  path: 'a.txt',
  hunks: [{ header: '@@ -1 +1 @@', lines: [{ kind: 'added', old: null, new: 1, text: 'a' }] }],
} as unknown as DiffFile

test('a document’s diff is whole; the chat’s keeps its box', () => {
  expect(renderToStaticMarkup(<DiffHunks file={file} whole />)).toContain('data-whole=""')
  expect(renderToStaticMarkup(<DiffHunks file={file} />)).not.toContain('data-whole')
  const sheet = readFileSync(new URL('../src/styles/tools.css', import.meta.url), 'utf8')
  expect(sheet).toMatch(/\.lx-diff-hunks\[data-whole\]\s*\{\s*max-height: none;/)
})
