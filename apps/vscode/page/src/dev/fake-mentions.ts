/**
 * The `@` rows of a made-up workspace, the way the extension answers them, level by level: the
 * top lists the open editors, the context rows and recent files, then the kind rows that lead into
 * a level; typed text searches files, folders and symbols. The levels are in `fake-levels.ts`.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'

import { CWD } from './fixtures.ts'
import { LEVELS } from './fake-levels.ts'
import { at, file, FILES, folder, FOLDERS } from './fake-rows.ts'

const EDITORS: readonly Suggestion[] = [
  file('src/sync/retry.ts', 'editors'),
  file('src/app.ts', 'editors'),
]

const row = (fields: Omit<Suggestion, 'scope'> & { readonly scope?: string }): Suggestion => ({
  scope: null,
  ...fields,
})

const CONTEXT: readonly Suggestion[] = [
  row({
    ref: { kind: 'problems', path: null },
    label: 'Problems',
    detail: '3 in 2 files',
    group: 'context',
    icon: 'problems',
  }),
  row({
    ref: { kind: 'terminal', terminal: 'zsh' },
    label: 'Terminal zsh',
    detail: 'bun test',
    group: 'context',
    icon: 'terminal',
  }),
  row({
    ref: { kind: 'changes', folder: CWD, scope: 'working' },
    label: 'Changes',
    detail: '4 files',
    group: 'context',
    icon: 'changes',
  }),
]

const KINDS: readonly Suggestion[] = [
  row({
    ref: null,
    scope: `dir:${CWD}`,
    label: 'Files & Folders',
    detail: '',
    group: 'kinds',
    icon: 'folder',
  }),
  row({
    ref: null,
    scope: 'symbols',
    label: 'Symbols',
    detail: '',
    group: 'kinds',
    icon: 'symbol',
  }),
  row({ ref: null, scope: 'git', label: 'Git', detail: '', group: 'kinds', icon: 'git' }),
  row({
    ref: null,
    scope: 'terminals',
    label: 'Terminals',
    detail: '',
    group: 'kinds',
    icon: 'terminal',
  }),
  row({
    ref: null,
    scope: 'sessions',
    label: 'Chats',
    detail: '',
    group: 'kinds',
    icon: 'session',
  }),
  row({ ref: null, scope: 'github', label: 'GitHub', detail: '', group: 'kinds', icon: 'github' }),
]

const SYMBOLS: readonly Suggestion[] = [
  row({
    ref: {
      kind: 'symbol',
      path: at('src/sync/retry.ts'),
      lines: { start: 12, end: 40 },
      name: 'retryWithBackoff',
      symbol: 'function',
    },
    label: 'retryWithBackoff',
    detail: 'src/sync/retry.ts',
    group: 'symbols',
    icon: 'symbol',
  }),
]

const TOP: Crumb = { scope: null, label: '@' }

function top(text: string): readonly Suggestion[] {
  const query = text.toLowerCase()
  if (query === '') {
    return [
      ...EDITORS,
      ...CONTEXT,
      ...FILES.slice(2, 5).map((path) => file(path, 'files')),
      ...KINDS,
    ]
  }
  const holds = (value: string) => value.toLowerCase().includes(query)
  return [
    ...FILES.filter(holds).map((path) => file(path, 'files')),
    ...FOLDERS.filter(holds).map((path) => folder(path)),
    ...SYMBOLS.filter((s) => holds(s.label)),
    ...KINDS.filter((k) => holds(k.label)),
  ]
}

/** A prefix ending in `:` takes an argument (`dir:<path>`); any other names one scope exactly. */
const opens = (prefix: string, scope: string): boolean =>
  prefix.endsWith(':') ? scope.startsWith(prefix) : scope === prefix

/** The rows and the path for `text` at `scope`; an unknown scope reads as the top. */
export function mentionsFor(
  text: string,
  scope: string | null,
): { readonly results: readonly Suggestion[]; readonly crumbs: readonly Crumb[] } {
  const level = scope === null ? undefined : LEVELS.find((each) => opens(each.prefix, scope))
  if (!level || scope === null) return { results: top(text), crumbs: [TOP] }
  const query = text.toLowerCase()
  const rows = level.rows(scope).filter((r) => r.label.toLowerCase().includes(query))
  return { results: rows, crumbs: [TOP, ...level.crumbs(scope)] }
}
