/**
 * GitHub for the `@` list and its chips, pure: the REST paths for a repository's open issues or
 * pull requests and for a search, the API's items parsed at the edge (S18), each as a row
 * (`#123 title`, the author, its state and when; assigned to the person first), an issue's or pull
 * request's text for a chip (cut at 32 KiB), and a cache whose entries expire when read.
 */
import type { Suggestion } from '@localix-code/contracts'
import { object } from '@localix-code/contracts'

import { capText } from '../context/cap-text.ts'
import { ago } from '@localix-code/runtime'

const GITHUB_KINDS = ['issues', 'pulls'] as const
export type GithubKind = (typeof GITHUB_KINDS)[number]

export const MAX_ISSUE_BYTES = 32 * 1024
const PAGE = 30

/** The path (under api.github.com) of the open items, newest first, or of a search for `text`. */
export function listPath(kind: GithubKind, repo: string, text: string): string {
  const query = text.trim()
  if (query.length > 0) {
    const q = `repo:${repo} is:${kind === 'issues' ? 'issue' : 'pr'} ${query}`
    return `/search/issues?q=${encodeURIComponent(q)}&per_page=${PAGE}`
  }
  return `/repos/${repo}/${kind}?state=open&per_page=${PAGE}&sort=created&direction=desc`
}

export interface GithubItem {
  readonly number: number
  readonly title: string
  readonly state: string
  readonly author: string
  readonly updatedAt: number
  readonly assignees: readonly string[]
  readonly pull: boolean
  readonly body: string
  /** How many comments it has. */
  readonly comments: number
}

const login = (value: unknown): string | null => {
  const name = object(value)?.['login']
  return typeof name === 'string' ? name : null
}

export function parseItem(raw: unknown): GithubItem | null {
  const item = object(raw)
  const number = item?.['number']
  const title = item?.['title']
  if (item === null || typeof number !== 'number' || typeof title !== 'string') return null
  const stamp = item['updated_at'] ?? item['created_at']
  const updated = typeof stamp === 'string' ? Date.parse(stamp) : Number.NaN
  const assignees = Array.isArray(item['assignees']) ? (item['assignees'] as unknown[]) : []
  return {
    number,
    title,
    state: typeof item['state'] === 'string' ? item['state'] : 'open',
    author: login(item['user']) ?? 'unknown',
    updatedAt: Number.isNaN(updated) ? 0 : updated,
    assignees: assignees.flatMap((entry) => login(entry) ?? []),
    pull: item['pull_request'] !== undefined,
    body: typeof item['body'] === 'string' ? item['body'] : '',
    comments: typeof item['comments'] === 'number' ? item['comments'] : 0,
  }
}

/** A list answer (an array) or a search answer (`items`), as items of one kind. */
export function parseList(raw: unknown, kind: GithubKind): readonly GithubItem[] {
  const list = Array.isArray(raw) ? (raw as unknown[]) : (object(raw)?.['items'] ?? [])
  const items = (Array.isArray(list) ? (list as unknown[]) : []).flatMap(
    (entry) => parseItem(entry) ?? [],
  )
  return items.filter((item) => item.pull === (kind === 'pulls'))
}

export function itemRows(
  items: readonly GithubItem[],
  context: {
    readonly kind: GithubKind
    readonly repo: string
    readonly me: string | null
    readonly now: number
  },
): readonly Suggestion[] {
  const { kind, repo, me, now } = context
  const mine = (item: GithubItem): boolean => me !== null && item.assignees.includes(me)
  return items
    .toSorted((a, b) => Number(mine(b)) - Number(mine(a)))
    .map((item) => {
      const label = `#${item.number} ${item.title}`
      const ref =
        kind === 'issues'
          ? ({ kind: 'issue', repo, number: item.number, label } as const)
          : ({ kind: 'pull', repo, number: item.number, label } as const)
      return {
        ref,
        scope: null,
        label,
        detail: [item.author, item.state, ago(item.updatedAt, now)].join(' · '),
        group: 'github' as const,
        icon: kind === 'issues' ? ('issue' as const) : ('pull' as const),
      }
    })
}

/** How many of the latest comments an item's text has, and a page of them holds. */
const LATEST = 10

/**
 * The paths of the pages that hold an item's latest comments, in their order: GitHub lists them
 * oldest first, so they are on the last page, and on the one before it when the last is not full.
 */
export function latestCommentPaths(
  repo: string,
  { number, comments }: Pick<GithubItem, 'number' | 'comments'>,
): readonly string[] {
  const last = Math.ceil(comments / LATEST)
  const pages = comments % LATEST === 0 ? [last] : [last - 1, last]
  return pages
    .filter((page) => page > 0)
    .map((page) => `/repos/${repo}/issues/${number}/comments?per_page=${LATEST}&page=${page}`)
}

export interface Comment {
  readonly author: string
  readonly body: string
}

export function parseComments(raw: unknown): readonly Comment[] {
  return (Array.isArray(raw) ? (raw as unknown[]) : []).flatMap((entry) => {
    const comment = object(entry)
    const body = comment?.['body']
    return typeof body === 'string' ? [{ author: login(comment?.['user']) ?? 'unknown', body }] : []
  })
}

export function parseFiles(raw: unknown): readonly string[] {
  return (Array.isArray(raw) ? (raw as unknown[]) : []).flatMap((entry) => {
    const file = object(entry)
    const name = file?.['filename']
    if (typeof name !== 'string') return []
    const count = (key: string): number => {
      const value = file?.[key]
      return typeof value === 'number' ? value : 0
    }
    return [`${name} (+${count('additions')} -${count('deletions')})`]
  })
}

/** The files of a pull request GitHub lists on one page, the most it gives at once. */
export const FILES_PAGE = 100

/** How many files a pull request changed, by its own answer; null when it does not say. */
export function changedFiles(raw: unknown): number | null {
  const count = object(raw)?.['changed_files']
  return typeof count === 'number' ? count : null
}

/** An issue's or pull request's text: title, state, author, body, files, the latest comments. */
export function itemText(
  repo: string,
  item: GithubItem,
  extra: {
    readonly comments: readonly Comment[]
    readonly files: readonly string[] | null
    /** How many files it changed, where `files` is only the first of them. */
    readonly filesInAll?: number | null
  },
): string {
  const what = item.pull ? 'Pull request' : 'Issue'
  const lines = [
    `${what} ${repo}#${item.number}: ${item.title}`,
    `State: ${item.state} · Author: ${item.author}`,
    '',
    item.body.trim().length > 0 ? item.body.trim() : '(no description)',
  ]
  if (extra.files !== null) {
    const listed = extra.files.length
    const all = extra.filesInAll ?? listed
    const count = all > listed ? `${listed} of ${all}` : `${listed}`
    lines.push('', `Changed files (${count}):`, ...extra.files)
  }
  const latest = extra.comments.slice(-LATEST)
  if (latest.length > 0) {
    lines.push('', `Latest comments (${latest.length}):`)
    for (const comment of latest) lines.push('', `${comment.author}:`, comment.body.trim())
  }
  return capText(lines.join('\n'), MAX_ISSUE_BYTES, what.toLowerCase())
}

/** Answers kept for a while; an entry is dropped when read after it expired (no timer, S9). */
export class Expiring<V> {
  private readonly entries = new Map<string, { readonly value: V; readonly until: number }>()

  constructor(
    private readonly ttl: number,
    private readonly limit = 64,
  ) {}

  get(key: string, now: number): V | undefined {
    const entry = this.entries.get(key)
    if (entry === undefined) return undefined
    if (entry.until > now) return entry.value
    this.entries.delete(key)
    return undefined
  }

  set(key: string, value: V, now: number): void {
    this.entries.delete(key)
    this.entries.set(key, { value, until: now + this.ttl })
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.limit) break
      this.entries.delete(oldest)
    }
  }
}
