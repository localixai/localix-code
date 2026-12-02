/**
 * The `@` levels' pure parts: scopes encoded and parsed back, a folder's entries (folders first,
 * ignored names out) and the crumbs down to it, the kind rows, the chats (this workspace's first),
 * the problems level, a level filtered by typed text, the Git menu and a commit's row.
 */
import { describe, expect, test } from 'bun:test'

import type { SessionRow } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import type { RepoSummary } from '../src/context/git.ts'
import { baseBranch, githubOf, githubRepo } from '../src/context/git-refs.ts'
import { commitRow, gitMenuRows, repoRows } from '../src/mentions/git-rows.ts'
import { ago } from '../src/mentions/labels.ts'
import {
  dirCrumbs,
  dirRows,
  kindRows,
  problemLevelRows,
  sessionRows,
} from '../src/mentions/level-rows.ts'
import { filterLevel } from '../src/mentions/rank-suggestions.ts'
import type { Scope } from '../src/mentions/scope.ts'
import { encodeScope, parseScope } from '../src/mentions/scope.ts'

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

const sid = (raw: string) => {
  const made = sessionId(raw)
  if (made === null) throw new Error('id')
  return made
}

describe('kinds, chats, problems, filtering', () => {
  test('kind rows lead and attach nothing; GitHub only with a remote', () => {
    const rows = kindRows('/w', true)
    expect(rows.map((row) => row.label)).toEqual([
      'Files & Folders',
      'Symbols',
      'Git',
      'Terminals',
      'Problems',
      'Chats',
      'GitHub',
    ])
    expect(rows.every((row) => row.ref === null && row.scope !== null)).toBe(true)
    expect(kindRows(null, false).map((row) => row.label)).not.toContain('GitHub')
  })

  test('chats in the workspace first, then newest; detail is the harness and when', () => {
    const now = Date.UTC(2026, 10, 29, 12)
    const harness = harnessId('claude')
    if (harness === null) throw new Error('harness')
    const row = (raw: string, cwd: string, minutes: number): SessionRow =>
      ({
        id: sid(raw),
        title: raw,
        cwd,
        harness: { id: harness, name: 'Claude Code' },
        updatedAt: now - minutes * 60_000,
      }) as unknown as SessionRow
    const rows = sessionRows(
      [row('elsewhere', '/x', 1), row('old', '/w', 300), row('new', '/w/sub', 5)],
      ['/w'],
      now,
    )
    expect(rows.map((entry) => [entry.label, entry.detail])).toEqual([
      ['new', 'Claude Code · 5 min ago'],
      ['old', 'Claude Code · 5 h ago'],
      ['elsewhere', 'Claude Code · 1 min ago'],
    ])
    expect(rows[0]?.ref).toEqual({ kind: 'session', session: 'new', label: 'new' })
  })

  test('problems: all, then files by count; a level filtered keeps its order', () => {
    const rows = problemLevelRows(5, [
      { path: '/w/a.ts', count: 1, where: '' },
      { path: '/w/src/b.ts', count: 4, where: 'src' },
      { path: '/w/c.ts', count: 0, where: '' },
    ])
    expect(rows.map((row) => [row.label, row.detail])).toEqual([
      ['All problems', '5 problems'],
      ['b.ts', '4 problems · src'],
      ['a.ts', '1 problem'],
    ])
    expect(filterLevel('b.ts', rows).map((row) => row.label)).toEqual(['b.ts'])
  })

  test('ago reads minutes, hours, days, then the date', () => {
    const now = Date.UTC(2026, 10, 29)
    expect(ago(now, now)).toBe('now')
    expect(ago(now - 2 * 86_400_000, now)).toBe('2 d ago')
    expect(ago(now - 40 * 86_400_000, now)).toBe('2026-10-20')
  })
})

const repo: RepoSummary = {
  folder: '/w/shop',
  name: 'shop',
  working: 2,
  staged: 1,
  base: 'origin/main',
  github: 'o/shop',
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
        parents: [],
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

  test('the base branch and the GitHub remote', () => {
    expect(baseBranch(['origin/HEAD', 'origin/master', 'main'])).toBe('origin/master')
    expect(baseBranch(['feature', 'main'])).toBe('main')
    expect(baseBranch(['feature'])).toBeNull()
    expect(githubOf('git@github.com:localixai/shop.git')).toBe('localixai/shop')
    expect(githubOf('https://github.com/localixai/shop')).toBe('localixai/shop')
    expect(githubOf('https://gitlab.com/a/b.git')).toBeNull()
    expect(
      githubRepo([
        { name: 'fork', fetchUrl: 'https://github.com/me/shop.git' },
        { name: 'origin', fetchUrl: 'https://github.com/o/shop.git' },
      ]),
    ).toBe('o/shop')
  })
})
