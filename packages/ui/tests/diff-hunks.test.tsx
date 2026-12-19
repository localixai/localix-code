/**
 * Unified diff rendering: code lines are syntax-highlighted by the file's language using the
 * shared flowdown highlighter, and pure-added files collapse the empty old line-number gutter.
 */
import { describe, expect, test } from 'bun:test'
import type { DiffFile } from '@localix-code/contracts'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { DiffHunks } from '../src/files/diff-hunks.tsx'

const ADDED_TS: DiffFile = {
  path: 'packages/core/tests/fold-text.test.ts',
  from: null,
  op: 'add',
  added: 3,
  removed: 0,
  hunks: [
    {
      header: '@@ -0,0 +1,3 @@',
      lines: [
        { old: null, new: 1, kind: 'added', text: '/** Header comment. */' },
        { old: null, new: 2, kind: 'added', text: "import { test } from 'bun:test'" },
        { old: null, new: 3, kind: 'added', text: 'const answer = 42' },
      ],
    },
  ],
}

describe('DiffHunks', () => {
  test('highlights TypeScript lines and collapses the empty gutter on pure-added files', () => {
    const html = renderToStaticMarkup(createElement(DiffHunks, { file: ADDED_TS, whole: true }))
    expect(html).toContain('flowdown lx-markdown lx-diff-hunks')
    expect(html).toContain('data-only="added"')
    expect(html).toContain('hljs-keyword')
    expect(html).toContain('hljs-comment')
    expect(html).toContain('hljs-string')
  })

  test('renders plain text when the file language is unknown', () => {
    const unknown: DiffFile = {
      ...ADDED_TS,
      path: 'NOTES.unknownext',
      hunks: [
        {
          header: '@@ -0,0 +1,1 @@',
          lines: [{ old: null, new: 1, kind: 'added', text: 'plain <tag> text' }],
        },
      ],
    }
    const html = renderToStaticMarkup(createElement(DiffHunks, { file: unknown }))
    expect(html).toContain('plain &lt;tag&gt; text')
    expect(html).not.toContain('hljs-')
  })
})
