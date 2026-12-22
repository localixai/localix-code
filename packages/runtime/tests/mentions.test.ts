/**
 * The `@` list's rows and their order, shared by every host: the order (open editors, then name
 * prefix, contains, fuzzy, shorter paths first), each row once and each group within its cap; the
 * context rows; the levels' scopes; the Git rows; the words of counts
 * and times.
 */
import { describe, expect, test } from 'bun:test'

import type { Suggestion } from '@localix-code/contracts'

import type { MentionRepo, Scope } from '../src/index.ts'
import { dirCrumbs, dirRows } from '../src/index.ts'
import {
  ago,
  commitRow,
  contextRows,
  encodeScope,
  fileRow,
  filterLevel,
  gitMenuRows,
  matchRank,
  parseScope,
  rankSuggestions,
  repoRows,
} from '../src/index.ts'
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

describe('scopes', () => {
  const all: Scope[] = [
    { level: 'top' },
    { level: 'dir', path: '/w/src/a:b' },
    { level: 'symbols' },
    { level: 'git' },
    { level: 'repo', folder: '/w' },
    { level: 'commits', folder: '/w' },
    { level: 'changed', folder: '/w' },
    { level: 'terminals' },
    { level: 'problems' },
    { level: 'sessions' },
    { level: 'github' },
    { level: 'signin' },
    { level: 'issues', repo: 'o/r' },
    { level: 'pulls', repo: 'o/r' },
  ]

  test('every level survives encoding and parsing', () => {
    for (const scope of all) expect(parseScope(encodeScope(scope))).toEqual(scope)
    expect(encodeScope({ level: 'commits', folder: '/w' })).toBe('git/commits:/w')
  })

  test('null, empty, unknown and argument-less scopes read as the top', () => {
    for (const raw of [null, '', 'nope', 'dir:', 'weird:x']) {
      expect(parseScope(raw)).toEqual({ level: 'top' })
    }
  })
})

describe('labels', () => {
  test('ago reads minutes, hours, days, then the date', () => {
    const now = Date.UTC(2026, 10, 29)
    expect(ago(now, now)).toBe('now')
    expect(ago(now - 2 * 86_400_000, now)).toBe('2 d ago')
    expect(ago(now - 40 * 86_400_000, now)).toBe('2026-10-20')
  })
})

const repo: MentionRepo = {
  folder: '/w/shop',
  name: 'shop',
  working: 2,
  staged: 1,
  base: 'origin/main',
}

describe('git rows', () => {
  test('a repository menu: changes (leading to the files), staged, branch, commits, files', () => {
    const rows = gitMenuRows(repo)
    expect(rows.map((row) => [row.label, row.ref?.kind ?? null, row.scope])).toEqual([
      ['Working changes', 'changes', 'git/changed:/w/shop'],
      ['Staged changes', 'changes', null],
      ['Branch vs origin/main', 'branch', null],
      ['Commits', null, 'git/commits:/w/shop'],
      ['Changed files', null, 'git/changed:/w/shop'],
    ])
    expect(gitMenuRows({ ...repo, staged: 0, base: null }).map((row) => row.label)).toEqual([
      'Working changes',
      'Commits',
      'Changed files',
    ])
    expect(repoRows([repo])[0]).toMatchObject({ label: 'shop', scope: 'git/repo:/w/shop' })
  })

  test('a commit: its subject, then the short hash, author and when', () => {
    const now = Date.UTC(2026, 10, 29, 12)
    const row = commitRow(
      '/w/shop',
      {
        hash: '0123456789abcdef',
        message: 'Fix the cart\n\nlonger body',
        authorName: 'Ann',
        authorDate: new Date(now - 3 * 3_600_000),
      },
      now,
    )
    expect(row.label).toBe('Fix the cart')
    expect(row.detail).toBe('0123456 · Ann · 3 h ago')
    expect(row.ref).toEqual({
      kind: 'commit',
      folder: '/w/shop',
      hash: '0123456789abcdef',
      label: '0123456 Fix the cart',
    })
    expect(filterLevel('01234', [row])).toHaveLength(1)
  })
})

describe('folder level', () => {
  test('folders first (each attaching and leading in), then files, ignored names out', () => {
    const rows = dirRows('/w', [
      { name: 'b.ts', folder: false },
      { name: 'src', folder: true },
      { name: 'node_modules', folder: true },
      { name: 'A.md', folder: false },
      { name: 'Docs', folder: true },
    ])
    expect(rows.map((row) => [row.label, row.scope, row.icon])).toEqual([
      ['Docs', 'dir:/w/Docs', 'folder'],
      ['src', 'dir:/w/src', 'folder'],
      ['A.md', null, 'file'],
      ['b.ts', null, 'file'],
    ])
    expect(rows[0]?.ref).toEqual({ kind: 'folder', path: '/w/Docs' })
  })

  test('a name with a backslash, which macOS and Linux allow, is shown whole', () => {
    const rows = dirRows('/w', [
      { name: 'a\\b', folder: true },
      { name: 'c\\d.ts', folder: false },
    ])
    expect(rows.map((row) => [row.label, row.detail, row.ref])).toEqual([
      ['a\\b', '', { kind: 'folder', path: '/w/a\\b' }],
      ['c\\d.ts', '', { kind: 'file', path: '/w/c\\d.ts', lines: null }],
    ])
  })

  test('crumbs from the workspace folder down; outside it one crumb', () => {
    const roots = [{ name: 'shop', path: '/w/shop' }]
    expect(dirCrumbs('/w/shop/src/ui', roots)).toEqual([
      { scope: 'dir:/w/shop', label: 'shop' },
      { scope: 'dir:/w/shop/src', label: 'src' },
      { scope: 'dir:/w/shop/src/ui', label: 'ui' },
    ])
    expect(dirCrumbs('/w/shop', roots)).toEqual([{ scope: 'dir:/w/shop', label: 'shop' }])
    expect(dirCrumbs('/tmp/x', roots)).toEqual([{ scope: 'dir:/tmp/x', label: 'x' }])
  })
})

describe('folder level paths', () => {
  test('a Windows path keeps its separator; a trailing one is dropped', () => {
    expect(dirRows('C:\\w', [{ name: 'a.ts', folder: false }])[0]?.ref).toEqual({
      kind: 'file',
      path: 'C:\\w\\a.ts',
      lines: null,
    })
    expect(dirCrumbs('/w/shop/src/', [{ name: 'shop', path: '/w/shop/' }])).toEqual([
      { scope: 'dir:/w/shop', label: 'shop' },
      { scope: 'dir:/w/shop/src', label: 'src' },
    ])
    expect(dirCrumbs('/w/shopping', [{ name: 'shop', path: '/w/shop' }])).toEqual([
      { scope: 'dir:/w/shopping', label: 'shopping' },
    ])
  })
})
