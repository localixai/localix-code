/**
 * The levels of the `@` list and their scope strings, pure: the page sends back the scope of the
 * row it drilled into, and the host reads it here. A scope is a name, or a name and an argument
 * after `:` (`dir:/abs/path`, `git/commits:/repo`, `github/issues:owner/name`, `board`, `pages`). A scope this host
 * does not know reads as the top.
 */

export type Scope =
  | { readonly level: 'top' }
  | { readonly level: 'dir'; readonly path: string }
  | { readonly level: 'symbols' }
  | { readonly level: 'git' }
  | { readonly level: 'repo'; readonly folder: string }
  | { readonly level: 'commits'; readonly folder: string }
  | { readonly level: 'changed'; readonly folder: string }
  | { readonly level: 'terminals' }
  | { readonly level: 'problems' }
  | { readonly level: 'sessions' }
  | { readonly level: 'github' }
  | { readonly level: 'signin' }
  | { readonly level: 'issues'; readonly repo: string }
  | { readonly level: 'pulls'; readonly repo: string }
  | { readonly level: 'board' }
  | { readonly level: 'pages' }

type Level = Scope['level']

/** The scope string of each level: a name alone, or a name and the level's argument. */
const NAMES: Readonly<Record<Level, string>> = {
  top: '',
  dir: 'dir',
  symbols: 'symbols',
  git: 'git',
  repo: 'git/repo',
  commits: 'git/commits',
  changed: 'git/changed',
  terminals: 'terminals',
  problems: 'problems',
  sessions: 'sessions',
  github: 'github',
  signin: 'github/signin',
  issues: 'github/issues',
  pulls: 'github/pulls',
  board: 'board',
  pages: 'pages',
}

type Arguments = {
  readonly [K in Level]: (scope: Extract<Scope, { readonly level: K }>) => string | null
}

const ARGUMENT: Arguments = {
  top: () => null,
  dir: (scope) => scope.path,
  symbols: () => null,
  git: () => null,
  repo: (scope) => scope.folder,
  commits: (scope) => scope.folder,
  changed: (scope) => scope.folder,
  terminals: () => null,
  problems: () => null,
  sessions: () => null,
  github: () => null,
  signin: () => null,
  issues: (scope) => scope.repo,
  pulls: (scope) => scope.repo,
  board: () => null,
  pages: () => null,
}

/** A scope as the string a row carries; null for the top. */
export function encodeScope(scope: Scope): string | null {
  const name = NAMES[scope.level]
  if (name.length === 0) return null
  const argument = (ARGUMENT[scope.level] as (scope: Scope) => string | null)(scope)
  return argument === null ? name : `${name}:${argument}`
}

const PLAIN: Readonly<Record<string, Scope>> = {
  symbols: { level: 'symbols' },
  git: { level: 'git' },
  terminals: { level: 'terminals' },
  problems: { level: 'problems' },
  sessions: { level: 'sessions' },
  github: { level: 'github' },
  'github/signin': { level: 'signin' },
  board: { level: 'board' },
  pages: { level: 'pages' },
}

const WITH_ARGUMENT: Readonly<Record<string, (argument: string) => Scope>> = {
  dir: (path) => ({ level: 'dir', path }),
  'git/repo': (folder) => ({ level: 'repo', folder }),
  'git/commits': (folder) => ({ level: 'commits', folder }),
  'git/changed': (folder) => ({ level: 'changed', folder }),
  'github/issues': (repo) => ({ level: 'issues', repo }),
  'github/pulls': (repo) => ({ level: 'pulls', repo }),
}

/** The level a scope string names; the top for null or one this host does not know. */
export function parseScope(raw: string | null): Scope {
  if (raw === null || raw.length === 0) return { level: 'top' }
  const plain = PLAIN[raw]
  if (plain !== undefined) return plain
  const colon = raw.indexOf(':')
  const make = colon > 0 ? WITH_ARGUMENT[raw.slice(0, colon)] : undefined
  const argument = raw.slice(colon + 1)
  return make === undefined || argument.length === 0 ? { level: 'top' } : make(argument)
}
