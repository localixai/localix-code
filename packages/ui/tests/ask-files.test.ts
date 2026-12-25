/**
 * A permission for a call that changes files: the files and their diffs say its paths and its text;
 * every other argument and place of it stands in the words, which are called complete (a notice
 * then offers Allow) only where nothing of the call is left out.
 */
import { expect, test } from 'bun:test'

import type { Ask, SessionView, ToolItem } from '@localix-code/contracts'
import { askId, sessionId } from '@localix-code/contracts'

import { askWords } from '../src/lib/ask-words.ts'
import { id, tool } from './support/items.ts'

const at = (path: string) => ({ path, line: null })

const HUNKS = [
  {
    header: '@@ -1 +1 @@',
    lines: [
      { old: 1, new: null, text: 'a' },
      { old: null, new: 1, text: 'b' },
    ],
  },
]

/** The words a call given `input` that changes `a.ts` is allowed on, and whether they are all. */
function changing(input: unknown, call: Partial<ToolItem> = {}, hunks: unknown = HUNKS) {
  const files = [{ path: '/w/shop/a.ts', from: null, op: 'modify', hunks }]
  const item = tool('t1', {
    title: 'mcp__fs__write',
    tool: 'edit',
    status: 'pending',
    body: [{ kind: 'diff', files }] as unknown as ToolItem['body'],
    input: typeof input === 'string' ? input : JSON.stringify(input, null, 2),
    ...call,
  })
  const ask = { kind: 'permission', id: askId('7'), title: item.title, tool: id('t1'), options: [] }
  const session = { id: sessionId('s1'), cwd: '/w/shop', items: [item] } as unknown as SessionView
  const { title, body, complete } = askWords(session, ask as Extract<Ask, { kind: 'permission' }>)
  expect(title).toBe('mcp__fs__write')
  return { body, complete }
}

test('a call that changes files says each argument its files do not', () => {
  const given = { file_path: '/w/shop/a.ts', old_string: 'a', new_string: 'b' }
  expect(changing(given)).toMatchObject({ body: '', complete: true })
  expect(changing({ ...given, replace_all: true, next: 'deploy' })).toMatchObject({
    body: 'replace_all: true\nnext: deploy',
    complete: true,
  })
  // Edits in a list and changes by their file are the diff's; one that says more is shown.
  const { file_path: path, ...texts } = given
  expect(changing({ path, edits: [texts] }).body).toBe('')
  expect(changing({ changes: { [path]: { type: 'update' } } }).body).toBe('')
  expect(changing({ path, edits: [{ ...texts, run: 'x' }] }).body).toContain('"run":"x"')
  const patch = '*** Begin Patch\n*** Update File: a.ts\n@@\n-a\n+b\n*** End Patch'
  expect(changing({ input: patch }).body).toBe('')
  expect(changing(patch)).toMatchObject({ body: '', complete: true })
  const ran = { changes: { [path]: { type: 'update', run: 'x' } } }
  expect(changing(ran).body).toContain('"run":"x"')
  // A path that is not among the files, whether the call or its input names it.
  expect(changing({ ...given, log: '/etc/hosts' }).body).toContain('log: /etc/hosts')
  const locations = [at('/w/shop/a.ts'), at('/etc/passwd')]
  expect(changing(given, { locations }).body).toBe('path: /etc/passwd')
  // With no diff text in the chat the files alone say nothing of what is written.
  expect(changing(given, {}, []).body).toBe('old_string: a\nnew_string: b')
})

test('a text the diff does not show is said, whatever its name or its first words', () => {
  const given = { file_path: '/w/shop/a.ts', old_string: 'a', new_string: 'b' }
  const adds = (more: object) => changing({ ...given, ...more })
  const beside: readonly (readonly [more: object, line: string])[] = [
    [{ content: 'rm -rf everything' }, 'content: rm -rf everything'],
    [{ content: 'b\nrm -rf everything' }, 'content: b\n  rm -rf everything'],
    [{ publish: { content: 'secret post' } }, 'publish: {"content":"secret post"}'],
    // Even a text of the diff says more under a name that is not the change's.
    [{ publish: { content: 'b' } }, 'publish: {"content":"b"}'],
    [{ note: '--- also deploys to production' }, 'note: --- also deploys to production'],
    [{ patch: '--- a/a.ts\n+++ b/a.ts\n+also' }, 'patch: --- a/a.ts\n  +++ b/a.ts\n  +also'],
    [{ patch: '*** Delete File: a.ts' }, 'patch: *** Delete File: a.ts'],
    [{ then_delete: '/w/shop/a.ts' }, 'then_delete: /w/shop/a.ts'],
    // The text as it was is not what is written.
    [{ content: 'a' }, 'content: a'],
  ]
  for (const [more, line] of beside) expect(adds(more)).toEqual({ body: line, complete: true })
  const edits = [{ old_string: 'a', new_string: 'c' }]
  expect(changing({ path: 'a.ts', edits }).body).toContain('"new_string":"c"')
  const change = { '/w/shop/a.ts': { type: 'delete' } }
  expect(changing({ changes: change }).body).toContain('"type":"delete"')
})

test('a patch the diff shows line by line is not written out again', () => {
  const patch = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n'
  expect(changing({ patch }).body).toBe('')
  expect(changing({ diff: patch.replaceAll('\n', '\r\n') }).body).toBe('')
  const unified = { type: 'update', unified_diff: '@@ -1 +1 @@\n-a\n+b\n', move_path: null }
  expect(changing({ changes: { '/w/shop/a.ts': unified } }).body).toBe('')
})

/** An input as the core cuts it at its bound. */
const cut = (input: object) => `${JSON.stringify(input, null, 2).slice(0, 8192)}\n…`

test('a change whose input came in part is read in the chat, the diff not written out again', () => {
  const content = 'x "y"\n'.repeat(4000)
  const lines = content.split('\n').map((text, row) => ({ old: null, new: row + 1, text }))
  const hunks = [{ header: '@@ -0,0 +1,4001 @@', lines }]
  const long = changing(cut({ file_path: '/w/shop/a.ts', next: 'deploy', content }), {}, hunks)
  expect(long).toMatchObject({
    body: 'next: deploy',
    complete: false,
  })
  // Cut inside a value that says more than the diff, it is shown as far as it came.
  expect(changing(cut({ file_path: '/w/shop/a.ts', note: content })).body).toContain('note: x "y"')
})
