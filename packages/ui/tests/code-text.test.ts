/**
 * A tool's text read as code: one fenced block unwrapped, the language from the fence or the
 * path, the four line-number prefixes taken into a gutter only when most lines carry rising
 * numbers, blank ends trimmed, and prose left to Markdown.
 */
import { expect, test } from 'bun:test'

import { codeText, fileCode, languageOf, toolCode, unfence } from '../src/lib/code-text.ts'

const READ = { path: '/w/src/a.ts', line: null, read: true }

test('a body that is one fence unwraps; prose around a fence does not', () => {
  expect(unfence('```ts\nconst a = 1\n```')).toEqual({ language: 'ts', text: 'const a = 1' })
  expect(unfence('````\n```inner```\n````')).toEqual({ language: null, text: '```inner```' })
  expect(unfence('Here:\n```ts\nx\n```')).toBeNull()
})

test('the language comes from the extension or a known name', () => {
  expect(languageOf('/w/src/a.ts')).toBe('ts')
  expect(languageOf('lib.rs')).toBe('rs')
  expect(languageOf('x/run.mjs')).toBe('js')
  expect(languageOf('ci.yml')).toBe('yaml')
  expect(languageOf('Dockerfile')).toBe('dockerfile')
  expect(languageOf('.gitignore')).toBeNull()
  expect(languageOf('README')).toBeNull()
})

test('each prefix format becomes a gutter starting at its first number', () => {
  const formats = [
    '    12→const a = 1\n    13\n    14→const b = 2',
    '12\tconst a = 1\n13\t\n14\tconst b = 2',
    '  12  const a = 1\n  13\n  14  const b = 2',
    'L12: const a = 1\nL13:\nL14: const b = 2',
  ]
  for (const text of formats) {
    const code = codeText(text, 'ts', null)
    expect(code.numbered).toBe(true)
    expect(code.lines.map((line) => line.number)).toEqual([12, 13, 14])
    expect(code.lines.map((line) => line.text)).toEqual(['const a = 1', '', 'const b = 2'])
  }
})

test('numbers that fall, or cover too few lines, stay in the text', () => {
  expect(codeText('3  a\n2  b\n1  c', null, null).numbered).toBe(false)
  const few = codeText('1→a\nplain\nplain\nplain\nplain', null, null)
  expect(few.numbered).toBe(false)
  expect(few.lines[0]?.text).toBe('1→a')
})

test('blank lines at either end are trimmed, before and after the gutter', () => {
  const code = codeText('\n\n     1\t/**\n     2\t * a\n     3\t\n\n', 'ts', null)
  expect(code.lines.map((line) => line.text)).toEqual(['/**', ' * a'])
})

test('a read is code even without a fence; other text only as one fence', () => {
  const read = toolCode('     1→fn main() {}\n     2→', { ...READ, path: '/w/main.rs' })
  expect(read?.language).toBe('rs')
  expect(read?.lines).toEqual([{ number: 1, text: 'fn main() {}' }])
  expect(
    toolCode('```json\n{"a": 1}\n```', { path: null, line: null, read: false })?.language,
  ).toBe('json')
  expect(toolCode('Found **3** matches', { path: null, line: null, read: false })).toBeNull()
})

test('an unnumbered read counts from the line the call names', () => {
  const code = toolCode('a\nb', { ...READ, line: 40 })
  expect(code?.numbered).toBe(true)
  expect(code?.lines.map((line) => line.number)).toEqual([40, 41])
  expect(toolCode('a', READ)?.numbered).toBe(false)
})

test('a file reads whole: every line numbered from 1, numbers in its text kept as text', () => {
  const code = fileCode('src/a.rs', '1 one\n2 two\n\nend\n')
  expect(code.language).toBe(languageOf('src/a.rs'))
  expect(code.numbered).toBe(true)
  expect(code.lines).toEqual([
    { number: 1, text: '1 one' },
    { number: 2, text: '2 two' },
    { number: 3, text: '' },
    { number: 4, text: 'end' },
  ])
  expect(fileCode('notes', '').lines).toEqual([{ number: 1, text: '' }])
})
