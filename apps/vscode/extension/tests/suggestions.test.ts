/**
 * The `@` list: the order (open editors, then name prefix, contains, fuzzy, shorter paths first),
 * each row once and each group within its cap, nothing typed keeping each group's order; the
 * context rows built from what the editor has; the folders of found files; the time budget.
 */
import { describe, expect, test } from 'bun:test'

import type { Suggestion, SymbolKind } from '@localix-code/contracts'

import { withinBudget } from '../src/mentions/budget.ts'
import type { Scheduler } from '../src/mentions/budget.ts'
import { contextRows, fileRow, foldersOf } from '../src/mentions/context-rows.ts'
import type { SymbolRow } from '../src/mentions/pick-symbols.ts'
import { pickSymbols } from '../src/mentions/pick-symbols.ts'
import { matchRank, rankSuggestions } from '../src/mentions/rank-suggestions.ts'

const file = (path: string, group: 'editors' | 'files' = 'files'): Suggestion =>
  fileRow(path, path.replace('/w/', ''), group)

describe('rankSuggestions', () => {
  test('open editors, then prefix, contains, fuzzy; shorter paths first', () => {
    const rows = [
      file('/w/lib/wrapper.ts'),
      file('/w/a/b/app.ts'),
      file('/w/app.ts'),
      file('/w/src/zapp.ts'),
      file('/w/src/zapp.ts', 'editors'),
      file('/w/x/apxp.ts'),
    ]
    const labels = rankSuggestions('app', rows).map(
      (row) => `${row.group}:${row.detail}/${row.label}`,
    )
    expect(labels).toEqual([
      'editors:src/zapp.ts',
      'files:/app.ts',
      'files:a/b/app.ts',
      'files:lib/wrapper.ts',
      'files:x/apxp.ts',
    ])
  })

  test('a row that does not match is left out', () => {
    expect(matchRank('zzz', file('/w/app.ts'))).toBeNull()
    expect(rankSuggestions('zzz', [file('/w/app.ts')])).toEqual([])
  })

  test('nothing typed keeps the order and the group caps', () => {
    const editors = Array.from({ length: 8 }, (_, index) => file(`/w/e${index}.ts`, 'editors'))
    const ranked = rankSuggestions('', [...editors, file('/w/recent.ts')])
    expect(ranked.map((row) => row.label)).toEqual([
      'e0.ts',
      'e1.ts',
      'e2.ts',
      'e3.ts',
      'e4.ts',
      'recent.ts',
    ])
  })
})

describe('contextRows', () => {
  test('selection, problems, terminals and changes, staged only when there are some', () => {
    const rows = contextRows({
      selection: { path: '/w/a.ts', lines: { start: 3, end: 9 } },
      problems: { workspace: 4, active: { path: '/w/a.ts', count: 1 } },
      terminals: [{ name: 'zsh', last: 'bun test' }],
      repositories: [
        { folder: '/w', name: 'w', working: 2, staged: 0 },
        { folder: '/v', name: 'v', working: 0, staged: 1 },
      ],
    })
    expect(rows.map((row) => [row.label, row.detail])).toEqual([
      ['a.ts:3-9', 'Selection'],
      ['Problems', '4 problems in the workspace'],
      ['Problems in a.ts', '1 problem'],
      ['Terminal: zsh', 'bun test'],
      ['Changes in w', '2 files'],
      ['Changes in v', '0 files'],
      ['Staged in v', '1 file'],
    ])
    expect(rows.every((row) => row.group === 'context')).toBe(true)
  })
})

describe('foldersOf', () => {
  test('the folders between the root and each file, each once', () => {
    expect(foldersOf('/w', ['/w/src/a/x.ts', '/w/src/b.ts', '/w/top.ts']).toSorted()).toEqual([
      '/w/src',
      '/w/src/a',
    ])
  })
})

const manual = () => {
  let fire: (() => void) | null = null
  let cancelled = false
  const scheduler: Scheduler = {
    set: (run) => {
      fire = run
      return () => {
        cancelled = true
      }
    },
  }
  return { scheduler, fire: () => fire?.(), cancelled: () => cancelled }
}

describe('withinBudget', () => {
  test('work in time gives its value and clears the timeout', async () => {
    const clock = manual()
    const done = await withinBudget(Promise.resolve(3), 10, () => undefined, clock.scheduler)
    expect(done).toEqual({ value: 3 })
    expect(clock.cancelled()).toBe(true)
  })

  test('late work answers null and is told to stop', async () => {
    const clock = manual()
    let stopped = false
    const pending = withinBudget(
      new Promise<number>(() => undefined),
      10,
      () => {
        stopped = true
      },
      clock.scheduler,
    )
    clock.fire()
    expect(await pending).toBeNull()
    expect(stopped).toBe(true)
  })
})

describe('@ fixes from a real run', () => {
  const problems: Suggestion = {
    ref: { kind: 'problems', path: null },
    label: 'Problems',
    detail: '0 problems in the workspace',
    group: 'context',
    scope: null,
    icon: 'problems',
  }
  const terminal: Suggestion = {
    ref: { kind: 'terminal', terminal: 'zsh' },
    label: 'Terminal: zsh',
    detail: 'bun test',
    group: 'context',
    scope: null,
    icon: 'terminal',
  }
  const changes: Suggestion = {
    ref: { kind: 'changes', folder: '/w', scope: 'working' },
    label: 'Changes in shop',
    detail: '2 files',
    group: 'context',
    scope: null,
    icon: 'changes',
  }

  test('context rows match only by a word of their own name, never fuzzily', () => {
    expect(matchRank('steps', problems)).toBeNull()
    expect(matchRank('prob', problems)).toBe(0)
    expect(matchRank('term', terminal)).toBe(0)
    expect(matchRank('zsh', terminal)).toBe(1)
    expect(matchRank('chan', changes)).toBe(0)
    expect(matchRank('shop', changes)).toBe(1)
    expect(matchRank('bun', terminal)).toBeNull()
    expect(matchRank('tzh', terminal)).toBeNull()
  })

  test('typed: matching files come before matching context rows', () => {
    const rows = [problems, file('/w/src/problems.ts'), terminal]
    expect(rankSuggestions('prob', rows).map((row) => row.label)).toEqual([
      'problems.ts',
      'Problems',
    ])
  })

  test('nothing typed keeps the order given: editors, recent files, then context', () => {
    const rows = [file('/w/a.ts', 'editors'), file('/w/recent.ts'), terminal]
    expect(rankSuggestions('', rows).map((row) => row.label)).toEqual([
      'a.ts',
      'recent.ts',
      'Terminal: zsh',
    ])
  })

  test('no problems rows when there are none', () => {
    const rows = contextRows({
      selection: null,
      problems: { workspace: 0, active: { path: '/w/a.ts', count: 0 } },
      terminals: [],
      repositories: [],
    })
    expect(rows).toEqual([])
  })
})

const symbol = (name: string, path: string, kind: SymbolKind): SymbolRow => ({
  ref: { kind: 'symbol', path, lines: { start: 1, end: 1 }, name, symbol: kind },
  label: name,
  detail: path,
  group: 'symbols',
  scope: null,
  icon: 'symbol',
})

describe('pickSymbols', () => {
  test('declarations only when there are some, each name once per file, at most the cap', () => {
    const picked = pickSymbols([
      symbol('steps', '/w/a.ts', 'variable'),
      symbol('steps', '/w/b.ts', 'variable'),
      symbol('Steps', '/w/c.ts', 'type'),
      symbol('Steps', '/w/c.ts', 'type'),
      symbol('runSteps', '/w/d.ts', 'function'),
    ])
    expect(picked.map((row) => `${row.label}@${row.ref.path}`)).toEqual([
      'Steps@/w/c.ts',
      'runSteps@/w/d.ts',
    ])
  })

  test('locals are kept when nothing else matched', () => {
    const locals = [symbol('steps', '/w/a.ts', 'variable'), symbol('steps', '/w/b.ts', 'variable')]
    expect(pickSymbols(locals)).toHaveLength(2)
    const many = Array.from({ length: 20 }, (_, index) =>
      symbol(`f${index}`, '/w/a.ts', 'function'),
    )
    expect(pickSymbols(many)).toHaveLength(12)
  })
})
