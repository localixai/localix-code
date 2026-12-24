/**
 * The editor's pure parts: the changed-file marks from the view state (and which paths changed),
 * command arguments parsed at the edge, fence languages and the picker's sections.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionView, ToolItem, ViewState } from '@localix-code/contracts'
import { itemId, sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { actionArgs, scmRoot, terminalName } from '../src/commands/command-args.ts'
import { changedFiles, changedPaths, marksMayChange } from '../src/decorations/changed-files.ts'
import { languageId } from '../src/editor/fence-language.ts'
import { bySection } from '../src/pick/pick-sections.ts'
import { fileRow } from '@localix-code/runtime'

function stateWith(tools: readonly ToolItem[]): ViewState {
  const id = sessionId('s1')
  if (id === null) throw new Error('session id')
  const session = {
    id,
    title: 'Fix login',
    harness: { id: 'claude', name: 'Claude Code' },
    items: tools,
  } as unknown as SessionView
  return { ...EMPTY_STATE, open: { [id]: session } }
}

function tool(
  id: string,
  op: 'add' | 'modify',
  path: string,
  status: ToolItem['status'] = 'completed',
): ToolItem {
  const item = itemId(id)
  if (item === null) throw new Error('item id')
  return {
    kind: 'tool',
    id: item,
    title: 'Edit',
    tool: 'edit',
    status,
    body: [{ kind: 'diff', files: [{ path, from: null, op, added: 1, removed: 0, hunks: [] }] }],
    locations: [],
    input: null,
    output: null,
    subagent: null,
    cancellable: false,
    rest: 'here',
    parent: null,
    startedAt: null,
    endedAt: null,
  }
}

describe('changed files', () => {
  test('each diff marks its path; an added file stays A; failed calls mark nothing', () => {
    const marks = changedFiles(
      stateWith([
        tool('t1', 'add', '/w/new.ts'),
        tool('t2', 'modify', '/w/new.ts'),
        tool('t3', 'modify', '/w/old.ts'),
        tool('t4', 'modify', '/w/no.ts', 'failed'),
      ]),
    )
    expect([...marks.entries()]).toEqual([
      ['/w/new.ts', { badge: 'A', tooltip: 'Changed by Claude Code in Fix login' }],
      ['/w/old.ts', { badge: 'M', tooltip: 'Changed by Claude Code in Fix login' }],
    ])
  })

  test('only the paths whose mark differs are reported', () => {
    const before = changedFiles(stateWith([tool('t1', 'modify', '/w/a.ts')]))
    const after = changedFiles(
      stateWith([tool('t1', 'modify', '/w/a.ts'), tool('t2', 'add', '/w/b.ts')]),
    )
    expect(changedPaths(before, after)).toEqual(['/w/b.ts'])
    expect(changedPaths(after, new Map())).toEqual(['/w/a.ts', '/w/b.ts'])
  })

  test('streamed text cannot change the marks', () => {
    const id = sessionId('s1')
    const item = itemId('t1')
    if (id === null || item === null) throw new Error('ids')
    expect(
      marksMayChange([{ op: 'item.append', session: id, id: item, text: 'x', terminal: null }]),
    ).toBe(false)
    expect(marksMayChange([{ op: 'session.close', id }])).toBe(true)
  })
})

describe('command arguments', () => {
  test('a terminal, a source control, our code action arguments', () => {
    expect(terminalName({ name: 'zsh', sendText: () => undefined })).toBe('zsh')
    expect(terminalName({ name: 'zsh' })).toBeNull()
    expect(scmRoot({ rootUri: { fsPath: '/w' } })).toBe('/w')
    expect(scmRoot('nope')).toBeNull()
    expect(actionArgs(['/w/a.ts', { start: 2, end: 3 }, ['bad']])).toEqual({
      path: '/w/a.ts',
      lines: { start: 2, end: 3 },
      messages: ['bad'],
    })
    expect(actionArgs(['/w/a.ts', { start: 3, end: 2 }])).toBeNull()
  })
})

describe('fence languages and picker sections', () => {
  test('short names map to the editor ids it knows, others are plain text', () => {
    const known = ['typescript', 'shellscript', 'plaintext', 'go']
    expect(languageId('ts', known)).toBe('typescript')
    expect(languageId('bash', known)).toBe('shellscript')
    expect(languageId('go', known)).toBe('go')
    expect(languageId('cobol', known)).toBe('plaintext')
    expect(languageId(null, known)).toBe('plaintext')
  })

  test('rows go to their sections in order, empty ones left out', () => {
    const sections = bySection([
      fileRow('/w/b.ts', 'b.ts', 'editors'),
      fileRow('/w/a.ts', 'a.ts', 'files'),
      {
        ref: { kind: 'problems', path: null },
        scope: null,
        label: 'Problems',
        detail: '',
        group: 'context',
        icon: 'problems',
      },
    ])
    expect(sections.map((entry) => entry.section)).toEqual([
      'Open Editors',
      'Context',
      'Files & Folders',
    ])
  })
})
