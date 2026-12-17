/**
 * Clickable URLs and file paths in terminals: detects web links, `file://` URIs, relative paths,
 * `~/...` paths, and absolute paths outside the repository across wrapped terminal rows.
 */
import type { TerminalScreen } from '@localix-code/contracts'
import { describe, expect, test } from 'bun:test'

import { externalFileTarget } from '../src/session/links/path-link.tsx'
import { findTerminalLink, scanLineLinks } from '../src/terminals/terminal-links.ts'

const screenOf = (
  rows: readonly string[],
  wrapped: readonly boolean[],
  cols = 40,
): TerminalScreen => ({
  cols,
  rows: rows.length,
  lines: rows.map((text) => (text === '' ? [] : [{ x: 0, text, look: null, wide: false }])),
  wrapped,
  cursor: null,
  colors: null,
  alternate: false,
  found: null,
})

describe('terminal link scanning', () => {
  test('detects http/https URLs with balanced parens and trims trailing punctuation', () => {
    const line = 'See https://en.wikipedia.org/wiki/Foo_(bar), and (http://localhost:3000/a).'
    const hits = scanLineLinks(line, '/Users/ana/repo')
    expect(hits.map((h) => h.target)).toEqual([
      { kind: 'url', url: 'https://en.wikipedia.org/wiki/Foo_(bar)' },
      { kind: 'url', url: 'http://localhost:3000/a' },
    ])
  })

  test('detects relative, home, file://, and outside-repo absolute file paths with line numbers', () => {
    const cwd = '/Users/ana/work/repo'
    const line =
      'src/app.ts:42:5 ../other/lib.rs:10 ~/notes.md:3-7 /etc/hosts file:///tmp/out%20file.log#L8'
    const hits = scanLineLinks(line, cwd)
    expect(hits.map((h) => h.target)).toEqual([
      { kind: 'file', path: '/Users/ana/work/repo/src/app.ts', lines: { start: 42, end: 42 } },
      { kind: 'file', path: '/Users/ana/work/other/lib.rs', lines: { start: 10, end: 10 } },
      { kind: 'file', path: '/Users/ana/notes.md', lines: { start: 3, end: 7 } },
      { kind: 'file', path: '/etc/hosts', lines: null },
      { kind: 'file', path: '/tmp/out file.log', lines: { start: 8, end: 8 } },
    ])
  })

  test('joins wrapped terminal rows so long URLs and paths highlight and click across rows', () => {
    const screen = screenOf(
      ['Open https://example.com/very/long/path/', 'to/page?x=1 now'],
      [true, false],
      40,
    )
    const hit = findTerminalLink(screen, { x: 4, y: 1 }, '/Users/ana/repo')
    expect(hit).toEqual({
      target: { kind: 'url', url: 'https://example.com/very/long/path/to/page?x=1' },
      marks: [
        { y: 0, from: 5, to: 39 },
        { y: 1, from: 0, to: 10 },
      ],
    })
  })

  test('chat externalFileTarget makes explicit out-of-repo file paths clickable without probing', () => {
    expect(externalFileTarget('/Users/ana/notes.md:12', '/Users/ana/repo')).toEqual({
      path: '/Users/ana/notes.md',
      lines: { start: 12, end: 12 },
      folder: false,
    })
    expect(externalFileTarget('~/todo.txt', '/Users/ana/repo')).toEqual({
      path: '/Users/ana/todo.txt',
      lines: null,
      folder: false,
    })
    expect(externalFileTarget('/etc/hosts', '/Users/ana/repo')).toEqual({
      path: '/etc/hosts',
      lines: null,
      folder: false,
    })
    expect(externalFileTarget('/Users/ana/repo/src/a.ts', '/Users/ana/repo')).toBeNull()
    expect(externalFileTarget('src/a.ts', '/Users/ana/repo')).toBeNull()
  })
})
