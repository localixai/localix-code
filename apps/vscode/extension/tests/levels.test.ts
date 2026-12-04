/**
 * The editor's `@` levels' pure parts: a folder's entries (folders first, ignored names out) and
 * the crumbs down to it, the kind rows, the chats (this workspace's first), the problems level, a
 * level filtered by typed text, and the base branch and GitHub remote of a repository. The rows
 * every host shares are the runtime's (`packages/runtime/tests/mentions.test.ts`).
 */
import { describe, expect, test } from 'bun:test'

import type { SessionRow } from '@localix-code/contracts'
import { harnessId, sessionId } from '@localix-code/contracts'

import { baseBranch, githubOf, githubRepo } from '../src/context/git-refs.ts'
import {
  dirCrumbs,
  dirRows,
  kindRows,
  problemLevelRows,
  sessionRows,
} from '../src/mentions/level-rows.ts'
import { filterLevel } from '@localix-code/runtime'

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
})

describe('git refs', () => {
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
