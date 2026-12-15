/**
 * The dev page's `@` levels: a folder's entries, Git (repository, recent commits), the commits,
 * Chats, and GitHub (issues, pull requests), each with the path the breadcrumb shows.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'

import { CWD } from './fixtures.ts'
import { file, FILES, folder, FOLDERS } from './fake-rows.ts'

export interface FakeLevel {
  readonly prefix: string
  readonly rows: (scope: string) => readonly Suggestion[]
  readonly crumbs: (scope: string) => readonly Crumb[]
}

const kind = (label: string, scope: string, icon: Suggestion['icon'], detail = ''): Suggestion => ({
  ref: null,
  scope,
  label,
  detail,
  group: 'kinds',
  icon,
})

const SUBJECTS = [
  'Back off exponentially in the sync retry',
  'Cap the retry delay at thirty seconds',
  'Add jitter to retries',
  'Move the queue into its own module',
  'Log the last error of a failed sync',
  'Fix the options merge order',
]

const commits = (): readonly Suggestion[] =>
  SUBJECTS.map((subject, n) => {
    const hash = `${(0xa1b2c3d + n * 7919).toString(16)}e9f0`
    return {
      ref: { kind: 'commit', folder: CWD, hash, label: subject },
      scope: null,
      label: subject,
      detail: `${hash.slice(0, 7)} · ${n + 1}h ago`,
      group: 'git',
      icon: 'commit',
    }
  })

const inside = (path: string): string => path.slice(CWD.length + 1)

function folderRows(scope: string): readonly Suggestion[] {
  const path = scope.slice('dir:'.length)
  const rel = path === CWD ? '' : inside(path)
  const child = (p: string) =>
    rel === ''
      ? !p.includes('/')
      : p.startsWith(`${rel}/`) && !p.slice(rel.length + 1).includes('/')
  return [...FOLDERS.filter(child).map(folder), ...FILES.filter(child).map((p) => file(p, 'files'))]
}

const github = (label: string, n: number, pull: boolean): Suggestion => ({
  ref: pull
    ? { kind: 'pull', repo: 'dev/atlas', number: n, label }
    : { kind: 'issue', repo: 'dev/atlas', number: n, label },
  scope: null,
  label,
  detail: `#${n}`,
  group: 'github',
  icon: pull ? 'pull' : 'issue',
})

export const LEVELS: readonly FakeLevel[] = [
  {
    prefix: 'dir:',
    rows: folderRows,
    crumbs: (scope) => {
      const path = scope.slice('dir:'.length)
      return [{ scope, label: path === CWD ? 'atlas' : inside(path) }]
    },
  },
  {
    prefix: 'git/commits:',
    rows: commits,
    crumbs: (scope) => [
      { scope: 'git', label: 'Git' },
      { scope, label: 'Commits' },
    ],
  },
  {
    prefix: 'git',
    rows: () => [
      kind('Commits', `git/commits:${CWD}`, 'commit', 'atlas'),
      kind('Changed files', `git/changed:${CWD}`, 'changes', '4'),
      {
        ref: { kind: 'branch', folder: CWD, base: 'main', label: 'sync-backoff' },
        scope: null,
        label: 'Branch sync-backoff',
        detail: 'since main',
        group: 'git',
        icon: 'branch',
      },
    ],
    crumbs: () => [{ scope: 'git', label: 'Git' }],
  },
  {
    prefix: 'sessions',
    rows: () => [
      {
        ref: { kind: 'session', session: 's2', label: 'Fix the flaky queue test' },
        scope: null,
        label: 'Fix the flaky queue test',
        detail: 'yesterday',
        group: 'sessions',
        icon: 'session',
      },
    ],
    crumbs: () => [{ scope: 'sessions', label: 'Chats' }],
  },
  {
    prefix: 'github',
    rows: () => [
      github('Retry storms after a network blip', 42, false),
      github('Settings page crashes on an empty policy', 37, false),
      github('Exponential backoff for sync', 51, true),
    ],
    crumbs: () => [{ scope: 'github', label: 'GitHub' }],
  },
]
