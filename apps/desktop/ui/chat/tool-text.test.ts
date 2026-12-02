//! A tool's text read as code, as a patch, or as neither.
import { expect, test } from 'bun:test'
import { codeOf, languageOf, patchFiles } from './tool-text'

test('a Read result is the file\'s lines with their own numbers, without the end\'s empty line', () => {
  const text = '```\n41\tconst x = 1\n42\texport function hello() { return "OLD" }\n43\t\n```'
  expect(codeOf(text, { path: '/w/src/b.ts', read: true })).toEqual({
    language: 'typescript',
    lines: [{ n: 41, text: 'const x = 1' }, { n: 42, text: 'export function hello() { return "OLD" }' }],
  })
})

test('a fenced block is code numbered from one, in the fence\'s language; prose is not code', () => {
  expect(codeOf('```rust\nfn main() {}\nlet a = 1;\n```')).toEqual({
    language: 'rust', lines: [{ n: 1, text: 'fn main() {}' }, { n: 2, text: 'let a = 1;' }],
  })
  expect(codeOf('The file was updated.')).toBeNull()
  expect(codeOf('Some `code` and\n```\nmore\n```\nafter')).toBeNull()
})

test('an Edit\'s git patch is its file and its hunks, for the diff tab\'s reader', () => {
  const patch = 'diff --git /w/src/b.ts /w/src/b.ts\n--- /w/src/b.ts\n+++ /w/src/b.ts\n' +
    '@@ -1,2 +1,2 @@\n const x = 1\n-export function hello() { return "OLD" }\n+export function hello() { return "NEW" }\n'
  expect(patchFiles(patch)).toEqual([{ path: '/w/src/b.ts', text: '@@ -1,2 +1,2 @@\n const x = 1\n' +
    '-export function hello() { return "OLD" }\n+export function hello() { return "NEW" }' }])
})

test('a removed line that reads like a header stays in its hunk; the next file starts after it', () => {
  const patch = '--- a/x.md\n+++ b/x.md\n@@ -3,1 +3,1 @@\n--- rule\n+*** rule\n' +
    '--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1 @@\n+hello\n'
  expect(patchFiles(patch)).toEqual([
    { path: 'x.md', text: '@@ -3,1 +3,1 @@\n--- rule\n+*** rule' },
    { path: 'new.txt', text: '@@ -0,0 +1 @@\n+hello' },
  ])
  expect(patchFiles('just words\n--- not a patch')).toBeNull()
})

test('a path names its language by extension or name', () => {
  expect(languageOf('/a/b/main.rs')).toBe('rust')
  expect(languageOf('Dockerfile')).toBe('dockerfile')
  expect(languageOf('notes')).toBeNull()
})
