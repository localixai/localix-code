/**
 * The `@` list's GitHub levels, through the editor's own GitHub sign-in: without it one row
 * leads to `github/signin`, which asks the person to sign in and then answers the GitHub level;
 * with it each repository with a github.com remote offers Issues and Pull requests, whose rows
 * are the 30 newest open ones (assigned to the person first), or a search for typed text, within
 * the time budget.
 */
import type { Crumb, Suggestion } from '@localix-code/contracts'

import type { GithubKind } from '../github/github-rows.ts'
import { itemRows } from '../github/github-rows.ts'
import { describeError } from '@localix-code/runtime'
import { withinBudget } from './budget.ts'
import { SLOW_BUDGET_MS } from './budgeted.ts'
import type { Found, Levels, MentionSources } from './level-types.ts'
import { filterLevel } from './rank-suggestions.ts'
import { encodeScope } from './scope.ts'
import { repositoriesIn } from './top-level.ts'

const GITHUB_CRUMB: Crumb = { scope: encodeScope({ level: 'github' }), label: 'GitHub' }

const SIGN_IN: Suggestion = {
  ref: null,
  scope: encodeScope({ level: 'signin' }),
  label: 'Sign in to GitHub',
  detail: 'to add issues and pull requests',
  group: 'github',
  icon: 'github',
}

async function githubLevel(text: string, sources: MentionSources, create: boolean): Promise<Found> {
  const signed = await sources.github.session(create)
  if (signed === null) return { results: [SIGN_IN], crumbs: [GITHUB_CRUMB], partial: false }
  const repos = [...new Set((await repositoriesIn(sources)).flatMap((repo) => repo.github ?? []))]
  const several = repos.length > 1
  const rows = repos.flatMap((repo): Suggestion[] => [
    {
      ref: null,
      scope: encodeScope({ level: 'issues', repo }),
      label: several ? `Issues in ${repo}` : 'Issues',
      detail: several ? '' : repo,
      group: 'github',
      icon: 'issue',
    },
    {
      ref: null,
      scope: encodeScope({ level: 'pulls', repo }),
      label: several ? `Pull requests in ${repo}` : 'Pull requests',
      detail: several ? '' : repo,
      group: 'github',
      icon: 'pull',
    },
  ])
  return { results: filterLevel(text, rows), crumbs: [GITHUB_CRUMB], partial: false }
}

const KIND_LABEL: Readonly<Record<GithubKind, string>> = {
  issues: 'Issues',
  pulls: 'Pull requests',
}

async function items(
  kind: GithubKind,
  repo: string,
  text: string,
  sources: MentionSources,
): Promise<Found> {
  const crumbs: Crumb[] = [
    GITHUB_CRUMB,
    { scope: encodeScope({ level: kind, repo }), label: KIND_LABEL[kind] },
  ]
  const abort = new AbortController()
  try {
    const done = await withinBudget(
      sources.github.list(kind, repo, text, abort.signal),
      SLOW_BUDGET_MS,
      () => abort.abort(),
    )
    if (done === null) return { results: [], crumbs, partial: true }
    if (done.value === null) return { results: [SIGN_IN], crumbs, partial: false }
    const me = await sources.github.me()
    return {
      results: itemRows(done.value, { kind, repo, me, now: Date.now() }),
      crumbs,
      partial: false,
    }
  } catch (error) {
    sources.log.warn(`@ GitHub ${kind} of ${repo}: ${describeError(error)}`)
    return { results: [], crumbs, partial: true }
  }
}

export const githubLevels: Pick<Levels, 'github' | 'signin' | 'issues' | 'pulls'> = {
  github: ({ text, sources }) => githubLevel(text, sources, false),
  signin: ({ text, sources }) => githubLevel(text, sources, true),
  issues: ({ scope, text, sources }) => items('issues', scope.repo, text, sources),
  pulls: ({ scope, text, sources }) => items('pulls', scope.repo, text, sources),
}
