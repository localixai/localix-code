/**
 * The made-up workspace's files and folders as `@` rows, shared by the dev page's levels.
 */
import type { Suggestion } from '@localix-code/contracts'

import { CWD } from './fixtures.ts'

export const FILES = [
  'src/sync/retry.ts',
  'src/sync/options.ts',
  'src/sync/queue.ts',
  'src/app.ts',
  'src/components/settings/advanced/RetryPolicyPanel.tsx',
  'docs/sync.md',
  'package.json',
  'README.md',
]
export const FOLDERS = ['src', 'src/sync', 'src/components', 'docs']

export const at = (path: string) => `${CWD}/${path}`
const dir = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
const base = (path: string) => path.split('/').pop() ?? path

export const file = (path: string, group: Suggestion['group']): Suggestion => ({
  ref: { kind: 'file', path: at(path), lines: null },
  scope: null,
  label: base(path),
  detail: dir(path),
  group,
  icon: 'file',
})

/** A folder attaches as itself, and → opens it as a level. */
export const folder = (path: string): Suggestion => ({
  ref: { kind: 'folder', path: at(path) },
  scope: `dir:${at(path)}`,
  label: base(path),
  detail: dir(path),
  group: 'folders',
  icon: 'folder',
})
