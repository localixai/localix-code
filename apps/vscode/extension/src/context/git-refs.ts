/**
 * What a repository's refs and remotes say, pure: the base branch a feature branch is compared
 * with (the upstream's default, `origin/main` or `origin/master`, else a local `main` or
 * `master`), and the `owner/name` of a remote on github.com.
 */

const BASES = ['origin/HEAD', 'origin/main', 'origin/master', 'upstream/main', 'main', 'master']

/** The first base that exists among `refs`; `origin/HEAD` stands for the remote's default. */
export function baseBranch(refs: readonly string[]): string | null {
  const known = new Set(refs)
  for (const base of BASES) {
    if (!known.has(base)) continue
    if (base !== 'origin/HEAD') return base
    // origin/HEAD names no branch of its own; the default is one of the remote's branches.
    const fallback = ['origin/main', 'origin/master'].find((name) => known.has(name))
    return fallback ?? base
  }
  return null
}

const GITHUB_URL = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/

/** `owner/name` of a github.com URL (https or ssh); null for any other. */
export function githubOf(url: string): string | null {
  const match = GITHUB_URL.exec(url.trim())
  return match === null ? null : `${match[1] ?? ''}/${match[2] ?? ''}`
}

/** The GitHub repository of the remotes, `origin` first. */
export function githubRepo(
  remotes: readonly {
    readonly name: string
    readonly fetchUrl?: string
    readonly pushUrl?: string
  }[],
): string | null {
  const ordered = remotes.toSorted(
    (a, b) => Number(b.name === 'origin') - Number(a.name === 'origin'),
  )
  for (const remote of ordered) {
    const repo = githubOf(remote.fetchUrl ?? remote.pushUrl ?? '')
    if (repo !== null) return repo
  }
  return null
}
