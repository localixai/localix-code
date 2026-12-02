/**
 * Chips read at send: the problems' text (errors first, `file:line:col`, the caps and how many
 * were left out), the terminal ring (a few per terminal, bounded bytes, escapes dropped), and a
 * draft resolved with stub readers, where a chip that cannot be read becomes a note.
 */
import { describe, expect, test } from 'bun:test'

import type { DraftPart } from '@localix-code/contracts'

import type { Problem } from '../src/context/problems-text.ts'
import { problemsText } from '../src/context/problems-text.ts'
import type { ContextReaders } from '../src/context/resolve-draft.ts'
import { resolveDraft } from '../src/context/resolve-draft.ts'
import { executionText, stripAnsi, TerminalRing } from '../src/context/terminal-ring.ts'

const problem = (line: number, severity: Problem['severity'], message = 'bad'): Problem => ({
  path: 'src/a.ts',
  line,
  column: 2,
  severity,
  message,
  source: 'ts 2304',
})

describe('problemsText', () => {
  test('errors first, one line each with place, severity, message and source', () => {
    const out = problemsText([problem(9, 'warning', 'unused'), problem(3, 'error', 'no\nname')])
    expect(out.text).toBe(
      'src/a.ts:3:2 error: no name [ts 2304]\nsrc/a.ts:9:2 warning: unused [ts 2304]',
    )
  })

  test('the count cap says how many were left out', () => {
    const many = Array.from({ length: 5 }, (_, index) => problem(index + 1, 'error'))
    const out = problemsText(many, 2)
    expect(out.shown).toBe(2)
    expect(out.left).toBe(3)
    expect(out.text.endsWith('(3 more left out)')).toBe(true)
  })

  test('the byte cap holds', () => {
    const many = Array.from({ length: 50 }, (_, index) =>
      problem(index + 1, 'error', 'x'.repeat(100)),
    )
    const out = problemsText(many, 200, 1000)
    expect(Buffer.byteLength(out.text) - '(00 more left out)'.length).toBeLessThanOrEqual(1000)
    expect(out.left).toBeGreaterThan(0)
  })

  test('none is said', () => {
    expect(problemsText([]).text).toBe('No problems.')
  })
})

describe('TerminalRing', () => {
  test('keeps the last few commands of each terminal', () => {
    const ring = new TerminalRing(2, 1000)
    for (const command of ['a', 'b', 'c']) ring.start('zsh', command)
    ring.start('bash', 'z')
    expect(ring.last('zsh')?.command).toBe('c')
    expect(ring.last('bash')?.command).toBe('z')
  })

  test('stays within its bytes, keeping the tail of a long output', () => {
    const ring = new TerminalRing(4, 50)
    const first = ring.start('zsh', 'old')
    ring.append('zsh', first, 'x'.repeat(30))
    const last = ring.start('zsh', 'new')
    ring.append('zsh', last, `${'y'.repeat(60)}END`)
    expect(ring.last('zsh')?.output.endsWith('END')).toBe(true)
    expect((ring.last('zsh')?.output.length ?? 0) + 'new'.length).toBeLessThanOrEqual(50)
  })

  test('escapes are dropped and the text says how it ended', () => {
    expect(stripAnsi('\u001B[31mred\u001B[0m\u001B]633;A\u0007 ok')).toBe('red ok')
    const ring = new TerminalRing()
    const run = ring.start('zsh', ' bun test ')
    ring.append('zsh', run, 'pass\n')
    expect(executionText(run)).toBe('$ bun test\npass\n(still running)')
    ring.end(run, 1)
    expect(executionText(run)).toBe('$ bun test\npass\n(exit code 1)')
  })
})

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
})
