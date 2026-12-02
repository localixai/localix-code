//! Paths written in an answer are found as a person reads them, and nothing else is.
import { expect, test } from 'bun:test'
import { bareSpans, baseName, fileUri, isPathLike, lineSuffix, linkTarget, shownPath, splitLines, uriPath }
  from './path-text'
import { sure } from '../test-page'

test('a line suffix is read off a written path in each of its forms', () => {
  expect(splitLines('src/a.rs:12')).toEqual({ path: 'src/a.rs', lines: { start: 12, end: 12 }, col: null })
  expect(splitLines('src/a.rs:12:4')).toEqual({ path: 'src/a.rs', lines: { start: 12, end: 12 }, col: 4 })
  expect(splitLines('a.rs:3-9')).toEqual({ path: 'a.rs', lines: { start: 3, end: 9 }, col: null })
  expect(splitLines('a.rs#L3-L9')).toEqual({ path: 'a.rs', lines: { start: 3, end: 9 }, col: null })
  expect(splitLines('a.rs:9-3').lines).toEqual({ start: 9, end: 9 })
  expect(splitLines('a.rs:0').lines).toBeNull()
  expect(splitLines('a.rs')).toEqual({ path: 'a.rs', lines: null, col: null })
  expect(lineSuffix({ start: 12, end: 12 })).toBe(':12')
  expect(lineSuffix({ start: 3, end: 9 })).toBe(':3-9')
  expect(lineSuffix(null)).toBe('')
})

test('a file address carries the lines and comes back to the same path', () => {
  expect(fileUri('/p/read#me.md', { start: 3, end: 9 })).toBe('file:///p/read%23me.md#L3-L9')
  expect(fileUri('/p/a b.rs', { start: 4, end: 4 })).toBe('file:///p/a%20b.rs#L4')
  expect(uriPath('file:///p/read%23me.md#L3-L9')).toEqual({ path: '/p/read#me.md', lines: { start: 3, end: 9 }, folder: false })
  expect(uriPath('file:///p/src/')).toEqual({ path: '/p/src/', lines: null, folder: true })
  expect(uriPath('https://example.com/a.rs')).toBeNull()
  expect(baseName('/p/src/')).toBe('src')
  expect(shownPath('/p/src/a.rs', '/p/')).toBe('src/a.rs')
  expect(shownPath('/elsewhere/a.rs', '/p')).toBe('/elsewhere/a.rs')
})

test('inline code is a path when it reads as one, never a package, a version or a sentence', () => {
  for (const path of ['src/a.ts', 'a.ts:12', './x.tsx', '~/notes.md', '/etc/hosts', 'a.ts#L3-L9', 'Cargo.toml',
    'scripts/ui']) expect(isPathLike(path), path).toBe(true)
  for (const text of ['@scope/pkg', '1.2.3', 'e.g.', 'a b.rs', 'https://x.dev/a.rs', 'npm install',
    'foo()', 'ab', 'a.b.c.d']) expect(isPathLike(text), text).toBe(false)
})

test('a Markdown link names a path unless it is a web address, a mail or an anchor', () => {
  expect(linkTarget('src/a.rs#L3')).toBe('src/a.rs#L3')
  expect(linkTarget('file:///p/a.rs#L3-L4')).toBe('/p/a.rs:3-4')
  expect(linkTarget('a%20b.rs')).toBe('a b.rs')
  for (const href of ['https://x.dev', 'mailto:a@b.c', '#top', '//cdn.x/a.js', '']) expect(linkTarget(href)).toBeNull()
})

test('bare paths in prose are found with their lines, and never inside a web address', () => {
  const text = 'See src/ui/app.jsx:12 and ./lib/x.rs, not https://x.dev/a/b.js or www.x.com/a.js; a.rs alone.'
  expect(bareSpans(text).map((span) => span.text)).toEqual(['src/ui/app.jsx:12', './lib/x.rs'])
  const first = sure(bareSpans(text)[0], 'the first path')
  expect(text.slice(first.start, first.end)).toBe('src/ui/app.jsx:12')
  expect(bareSpans('no paths here')).toEqual([])
})
