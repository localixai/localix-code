/**
 * A commit's and a branch's text for a chip, pure over the narrow repository (`git-api.ts`), so
 * a fake one tests it: a commit as its subject, author, date and body, then its patch (each
 * changed file's diff against the parent, or against the empty tree for the first commit); a
 * branch as its commits since the merge base with the base branch, then the diff since it. Each
 * is cut at 64 KiB, saying so.
 */
import type { GitCommit, GitRepository } from './git-api.ts'

export const MAX_HISTORY_BYTES = 64 * 1024
const MAX_BRANCH_COMMITS = 50
/** Git's empty tree: what the first commit's patch is taken against. */
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

/** Cuts `text` to `max` bytes at a line end, saying what was cut. */
export function capText(text: string, max: number, what: string): string {
  if (Buffer.byteLength(text, 'utf8') <= max) return text
  const cut = Buffer.from(text, 'utf8').subarray(0, max).toString('utf8')
  const end = cut.lastIndexOf('\n')
  return `${end > 0 ? cut.slice(0, end) : cut}\n(the ${what} is longer; cut at ${Math.round(max / 1024)} KiB)`
}

function commitHeader(commit: GitCommit): string {
  const [subject = '', ...body] = commit.message.split('\n')
  const date = commit.authorDate === undefined ? null : commit.authorDate.toISOString()
  return [
    `commit ${commit.hash}`,
    ...(commit.authorName === undefined ? [] : [`Author: ${commit.authorName}`]),
    ...(date === null ? [] : [`Date: ${date}`]),
    '',
    `    ${subject}`,
    ...body.map((line) => (line.length > 0 ? `    ${line}` : '')),
  ]
    .join('\n')
    .trimEnd()
}

function changedPaths(changes: unknown): readonly string[] {
  if (!Array.isArray(changes)) return []
  return changes.flatMap((change: unknown) => {
    if (typeof change !== 'object' || change === null || !('uri' in change)) return []
    const uri = change.uri
    return typeof uri === 'object' &&
      uri !== null &&
      'fsPath' in uri &&
      typeof uri.fsPath === 'string'
      ? [uri.fsPath]
      : []
  })
}

/** Each changed file's patch between two refs, stopping once `max` bytes are gathered. */
async function patchBetween(
  repo: GitRepository,
  from: string,
  to: string,
  max: number,
): Promise<string> {
  if (repo.diffBetween === undefined) return '(this editor cannot show the patch)'
  const parts: string[] = []
  let size = 0
  for (const path of changedPaths(await repo.diffBetween(from, to))) {
    const patch = await repo.diffBetween(from, to, path)
    if (typeof patch !== 'string') continue
    parts.push(patch)
    size += Buffer.byteLength(patch, 'utf8')
    if (size > max) break
  }
  return parts.join('\n')
}

export async function commitText(repo: GitRepository, hash: string): Promise<string | null> {
  if (repo.getCommit === undefined) return null
  const commit = await repo.getCommit(hash)
  const parent = commit.parents[0] ?? EMPTY_TREE
  const patch = await patchBetween(repo, parent, commit.hash, MAX_HISTORY_BYTES)
  return capText(`${commitHeader(commit)}\n\n${patch}`.trimEnd(), MAX_HISTORY_BYTES, 'commit')
}

export async function branchText(repo: GitRepository, base: string): Promise<string | null> {
  if (repo.getMergeBase === undefined || repo.log === undefined) return null
  const head = repo.state.HEAD?.name ?? 'HEAD'
  const mergeBase = await repo.getMergeBase(base, 'HEAD')
  if (mergeBase === undefined) return null
  const commits = await repo.log({ range: `${mergeBase}..HEAD`, maxEntries: MAX_BRANCH_COMMITS })
  const list = commits.map(
    (commit) => `${commit.hash.slice(0, 8)} ${commit.message.split('\n')[0] ?? ''}`,
  )
  const patch = await patchBetween(repo, mergeBase, 'HEAD', MAX_HISTORY_BYTES)
  const text = [
    `Branch ${head} against ${base} (merge base ${mergeBase.slice(0, 8)}), ${commits.length} commits:`,
    ...list,
    '',
    patch,
  ].join('\n')
  return capText(text.trimEnd(), MAX_HISTORY_BYTES, 'branch diff')
}
