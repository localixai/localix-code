/**
 * Chips read at send: a draft resolved with stub readers, where a chip that cannot be read becomes
 * a note.
 */

import { describe, expect, test } from 'bun:test'

import type { DraftPart } from '@localix-code/contracts'

import type { ContextReaders } from '../src/resolve-draft.ts'
import { resolveDraft } from '../src/resolve-draft.ts'

function readers(overrides: Partial<ContextReaders> = {}): {
  read: ContextReaders
  logged: string[]
} {
  const logged: string[] = []
  const read: ContextReaders = {
    lines: async () => 'const a = 1',
    problems: async (path) => `problems of ${path ?? 'all'}`,
    terminal: async () => null,
    changes: async () => '',
    commit: async (_folder, hash) => `commit ${hash}`,
    branch: async () => null,
    github: async (_kind, repo, number) => `issue ${repo}#${number}`,
    log: (text) => logged.push(text),
    ...overrides,
  }
  return { read, logged }
}

describe('resolveDraft', () => {
  test('every kind of chip becomes its prompt part, in order', async () => {
    const draft: DraftPart[] = [
      { kind: 'text', text: 'look at ' },
      { kind: 'ref', ref: { kind: 'file', path: '/w/a.ts', lines: null } },
      { kind: 'ref', ref: { kind: 'folder', path: '/w/src' } },
      { kind: 'ref', ref: { kind: 'selection', path: '/w/a.ts', lines: { start: 3, end: 9 } } },
      {
        kind: 'ref',
        ref: {
          kind: 'symbol',
          path: '/w/a.ts',
          lines: { start: 1, end: 2 },
          name: 'run',
          symbol: 'function',
        },
      },
      { kind: 'ref', ref: { kind: 'problems', path: '/w/a.ts' } },
      { kind: 'ref', ref: { kind: 'changes', folder: '/w/shop', scope: 'staged' } },
      { kind: 'image', mime: 'image/png', data: 'AAAA', name: null },
    ]
    const { read } = readers()
    const parts = await resolveDraft(draft, read)
    expect(parts).toEqual([
      { kind: 'text', text: 'look at ' },
      { kind: 'file', path: '/w/a.ts', lines: null },
      { kind: 'folder', path: '/w/src' },
      {
        kind: 'snippet',
        path: '/w/a.ts',
        lines: { start: 3, end: 9 },
        text: 'const a = 1',
        label: 'a.ts:3-9',
      },
      {
        kind: 'snippet',
        path: '/w/a.ts',
        lines: { start: 1, end: 2 },
        text: 'const a = 1',
        label: 'run',
      },
      {
        kind: 'context',
        source: 'problems',
        label: 'Problems in a.ts',
        text: 'problems of /w/a.ts',
        ref: null,
      },
      {
        kind: 'context',
        source: 'changes',
        label: 'Staged changes in shop',
        text: 'No changes.',
        ref: null,
      },
      { kind: 'image', mime: 'image/png', data: 'AAAA', name: null },
    ])
  })

  test('a chip that cannot be read is a note and a log line, never dropped', async () => {
    const { read, logged } = readers({
      lines: async () => {
        throw new Error('gone')
      },
    })
    const parts = await resolveDraft(
      [
        { kind: 'ref', ref: { kind: 'terminal', terminal: 'zsh' } },
        { kind: 'ref', ref: { kind: 'selection', path: '/w/a.ts', lines: { start: 1, end: 1 } } },
      ],
      read,
    )
    expect(parts).toEqual([
      { kind: 'text', text: '[Terminal: zsh: no command output was captured]' },
      { kind: 'text', text: '[selection: gone]' },
    ])
    expect(logged).toHaveLength(2)
  })
})

describe('resolveDraft: git, GitHub and chats', () => {
  test('git, GitHub and chat chips: context text, a chat named for the core', async () => {
    const { read } = readers()
    const parts = await resolveDraft(
      [
        { kind: 'ref', ref: { kind: 'commit', folder: '/w', hash: 'abc', label: 'abc Fix' } },
        { kind: 'ref', ref: { kind: 'issue', repo: 'o/r', number: 7, label: '#7 Bug' } },
        { kind: 'ref', ref: { kind: 'session', session: 's1', label: 'Earlier chat' } },
        {
          kind: 'ref',
          ref: {
            kind: 'branch',
            folder: '/w',
            base: 'origin/main',
            label: 'Branch vs origin/main',
          },
        },
      ],
      read,
    )
    expect(parts).toEqual([
      { kind: 'context', source: 'commit', label: 'abc Fix', text: 'commit abc', ref: null },
      { kind: 'context', source: 'issue', label: '#7 Bug', text: 'issue o/r#7', ref: null },
      { kind: 'context', source: 'session', label: 'Earlier chat', text: '', ref: 's1' },
      { kind: 'text', text: '[Branch vs origin/main: the branch could not be compared]' },
    ])
  })

  test("a page's part keeps its address, which its chip opens later; a closed tab says so", async () => {
    const page = { kind: 'page', tab: 4, url: 'https://e.com/a', label: 'A page' } as const
    const { read } = readers({ page: async () => 'Page: A page' })
    expect(await resolveDraft([{ kind: 'ref', ref: page }], read)).toEqual([
      {
        kind: 'context',
        source: 'page',
        label: 'A page',
        text: 'Page: A page',
        ref: 'https://e.com/a',
      },
    ])
    const closed = readers({ page: async () => null })
    expect(await resolveDraft([{ kind: 'ref', ref: page }], closed.read)).toEqual([
      { kind: 'text', text: '[A page: the tab is closed or shows another page]' },
    ])
  })
})
