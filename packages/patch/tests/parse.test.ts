/**
 * The parser on the patches agents and git write: several files in one, a new file, a deleted
 * one, a rename, the plain form without `diff --git`, a missing final newline, CRLF; and a patch
 * that does not apply.
 */
import { describe, expect, test } from 'bun:test'

import { applyForward, applyReverse } from '../src/apply.ts'
import { parsePatch } from '../src/parse.ts'

const MULTI = [
  'diff --git a/src/main.ts b/src/main.ts',
  'index 3879a5d..7a5499d 100644',
  '--- a/src/main.ts',
  '+++ b/src/main.ts',
  '@@ -1,2 +1,2 @@ export function main()',
  '-console.log(1)',
  '+console.log(2)',
  ' -- not a header',
  'diff --git a/new.txt b/new.txt',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/new.txt',
  '@@ -0,0 +1 @@',
  '+hello',
  '\\ No newline at end of file',
  'diff --git a/old.txt b/old.txt',
  'deleted file mode 100644',
  '--- a/old.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
  'diff --git a/a.ts b/b.ts',
  'similarity index 100%',
  'rename from a.ts',
  'rename to b.ts',
  '',
].join('\n')

describe('parsePatch', () => {
  test('several files: modify, add, delete and a rename', () => {
    const files = parsePatch(MULTI)
    expect(files.map((file) => [file.op, file.oldPath, file.newPath])).toEqual([
      ['modify', 'src/main.ts', 'src/main.ts'],
      ['add', null, 'new.txt'],
      ['delete', 'old.txt', null],
      ['move', 'a.ts', 'b.ts'],
    ])
    const [main, added] = files
    expect(main?.hunks[0]?.lines).toEqual([
      { kind: 'removed', text: 'console.log(1)', old: 1, new: null },
      { kind: 'added', text: 'console.log(2)', old: null, new: 1 },
      { kind: 'context', text: '-- not a header', old: 2, new: 2 },
    ])
    expect([main?.added, main?.removed]).toEqual([1, 1])
    expect(added?.hunks[0]?.newMissingNewline).toBe(true)
  })

  test('a new file applies to nothing, and back', () => {
    const added = parsePatch(MULTI)[1]
    if (!added) throw new Error('no file')
    expect(applyForward('', added)).toBe('hello')
    expect(applyReverse('hello', added)).toBe('')
  })

  test('the plain form, CRLF line ends and a timestamp after the path', () => {
    const plain =
      '--- x.txt\t2026-11-29\r\n+++ x.txt\t2026-11-29\r\n@@ -1,2 +1,2 @@\r\n a\r\n-b\r\n+c\r\n'
    const [file] = parsePatch(plain)
    expect(file?.oldPath).toBe('x.txt')
    if (!file) throw new Error('no file')
    expect(applyForward('a\r\nb\r\n', file)).toBe('a\r\nc\r\n')
  })

  test('a hunk that is nowhere in the text does not apply', () => {
    const [file] = parsePatch('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-gone\n+new\n')
    if (!file) throw new Error('no file')
    expect(applyForward('something else\n', file)).toBeNull()
  })

  test('text with no diff gives no file', () => {
    expect(parsePatch('just words\n')).toEqual([])
  })
})
