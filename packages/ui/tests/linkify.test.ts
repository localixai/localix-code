/**
 * Paths in the agent's Markdown: which inline code, link targets and bare prose read as paths,
 * and how a line suffix is read off. Web addresses, version numbers and abbreviations never do.
 */
import { expect, test } from 'bun:test'

import {
  bareSpans,
  isPathLike,
  lineSuffix,
  linkTarget,
  proseSpans,
  splitLines,
} from '../src/lib/linkify.ts'

test('a line suffix is read off in every written form', () => {
  expect(splitLines('a.ts')).toEqual({ path: 'a.ts', lines: null })
  expect(splitLines('a.ts:12')).toEqual({ path: 'a.ts', lines: { start: 12, end: 12 } })
  expect(splitLines('a.ts:12:4')).toEqual({ path: 'a.ts', lines: { start: 12, end: 12 } })
  expect(splitLines('a.ts:3-9')).toEqual({ path: 'a.ts', lines: { start: 3, end: 9 } })
  expect(splitLines('src/a.ts#L3-L9')).toEqual({ path: 'src/a.ts', lines: { start: 3, end: 9 } })
  expect(splitLines('src/a.ts#L7')).toEqual({ path: 'src/a.ts', lines: { start: 7, end: 7 } })
  expect(splitLines('a.ts#L3C2-L9C1')).toEqual({ path: 'a.ts', lines: { start: 3, end: 9 } })
  expect(splitLines('a.ts:9-3')).toEqual({ path: 'a.ts', lines: { start: 9, end: 9 } })
  expect(splitLines('a.ts:0')).toEqual({ path: 'a.ts', lines: null })
})

test('a range reads as one line or a span', () => {
  expect(lineSuffix(null)).toBe('')
  expect(lineSuffix({ start: 12, end: 12 })).toBe(':12')
  expect(lineSuffix({ start: 3, end: 9 })).toBe(':3-9')
})

test('inline code that is a path', () => {
  for (const text of [
    'src/a.ts',
    'a.ts',
    'a.ts:12',
    'a.ts:12:4',
    './x/y.tsx',
    '../up.md',
    'src/a.ts#L3-L9',
    '/Users/dev/code/atlas/package.json',
    '~/notes/todo.md',
    'packages/ui/src',
    'C:\\work\\app.ts',
    'README.md',
  ]) {
    expect([text, isPathLike(text)]).toEqual([text, true])
  }
})

test('inline code that is no path', () => {
  for (const text of [
    'https://example.com/a.ts',
    '1.2.3',
    'v1.2',
    'e.g.',
    'foo()',
    'a = b.c',
    'npm install',
    '@types/node',
    'config.retry.max.ms',
    '/',
    'x',
    'retry',
    '"src/a.ts"',
  ]) {
    expect([text, isPathLike(text)]).toEqual([text, false])
  }
})

test('a link target is a path unless it is a web address, a mail or an anchor', () => {
  expect(linkTarget('src/a.ts')).toBe('src/a.ts')
  expect(linkTarget('src/a.ts#L3-L9')).toBe('src/a.ts#L3-L9')
  expect(linkTarget('./My%20File.md')).toBe('./My File.md')
  expect(linkTarget('file:///Users/dev/a.ts')).toBe('/Users/dev/a.ts')
  expect(linkTarget('file:///c:/w/a.ts')).toBe('c:/w/a.ts')
  expect(linkTarget('Makefile')).toBe('Makefile')
  expect(linkTarget('https://example.com/a.ts')).toBeNull()
  expect(linkTarget('mailto:a@b.c')).toBeNull()
  expect(linkTarget('#section')).toBeNull()
  expect(linkTarget('//cdn.example.com/x.js')).toBeNull()
  expect(linkTarget('')).toBeNull()
})

test('a note’s file is asked about with the spaces of its name', () => {
  expect(isPathLike('Projects/Garden app.md')).toBe(true)
  expect(isPathLike('Заметки о саде.md')).toBe(true)
  expect(isPathLike('cat a.md | wc')).toBe(false)
  expect(isPathLike('see it.')).toBe(false)
})

const texts = (text: string) => bareSpans(text).map((span) => span.text)

test('bare paths in prose are found conservatively', () => {
  expect(texts('Changed src/sync/retry.ts and src/a.ts:12 today.')).toEqual([
    'src/sync/retry.ts',
    'src/a.ts:12',
  ])
  expect(texts('See ./docs/guide.md, then /Users/dev/a.json.')).toEqual([
    './docs/guide.md',
    '/Users/dev/a.json',
  ])
  expect(texts('Open https://example.com/src/a.ts now')).toEqual([])
  expect(texts('Read www.example.com/a/b.html')).toEqual([])
  expect(texts('Version 1.2.3, e.g. and/or TCP/IP, km/h.')).toEqual([])
  expect(texts('a retry.ts alone')).toEqual([])
  const [span] = bareSpans('x src/a.ts y')
  expect(span).toEqual({ start: 2, end: 10, text: 'src/a.ts' })
})

test('a note’s link is found by its brackets, with its own words or its target’s', () => {
  expect(
    proseSpans('See [[Daily/2026-12-24]], [[Plan#Next steps]] and [[Plan|the plan]].'),
  ).toEqual([
    { start: 4, end: 24, text: '[[Daily/2026-12-24]]', label: 'Daily/2026-12-24' },
    { start: 26, end: 45, text: '[[Plan#Next steps]]', label: 'Plan > Next steps' },
    { start: 50, end: 67, text: '[[Plan]]', label: 'the plan' },
  ])
  // A path inside a note's link is the note's; one beside it is its own.
  expect(proseSpans('[[notes/a.md]] and src/b.ts').map((span) => span.text)).toEqual([
    '[[notes/a.md]]',
    'src/b.ts',
  ])
  expect(proseSpans('if [ -f x ]; then a[[0]')).toEqual([])
})
