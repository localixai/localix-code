/**
 * GitHub through the editor's own GitHub sign-in, used only when the person adds GitHub context
 * (S21: the agents never see the token; it goes to api.github.com alone and is never logged).
 * Lists are kept for a minute (`Expiring`), so moving through the `@` levels does not ask again.
 */
import * as vscode from 'vscode'

import type { Log } from '../daemon/daemon-process.ts'
import { describeError } from '../safe-log.ts'
import type { GithubItem, GithubKind } from './github-rows.ts'
import {
  Expiring,
  itemText,
  listPath,
  parseComments,
  parseFiles,
  parseItem,
  parseList,
} from './github-rows.ts'

const API = 'https://api.github.com'
const LIST_TTL_MS = 60_000
const TEXT_TIMEOUT_MS = 8000

interface Signed {
  readonly token: string
  readonly login: string
}

export class GitHub {
  private readonly lists = new Expiring<readonly GithubItem[]>(LIST_TTL_MS)

  constructor(
    private readonly log: Log,
    private readonly now: () => number = Date.now,
  ) {}

  /** The editor's GitHub session; `create` asks the person to sign in. Null when there is none. */
  async session(create: boolean): Promise<Signed | null> {
    try {
      const options = create ? { createIfNone: true } : { createIfNone: false, silent: true }
      const session = await vscode.authentication.getSession('github', ['repo'], options)
      return session === undefined
        ? null
        : { token: session.accessToken, login: session.account.label }
    } catch (error) {
      this.log.info(`GitHub sign-in: ${describeError(error)}`)
      return null
    }
  }

  /** Open items (or a search's), newest first; null when not signed in. */
  async list(
    kind: GithubKind,
    repo: string,
    text: string,
    signal: AbortSignal,
  ): Promise<readonly GithubItem[] | null> {
    const signed = await this.session(false)
    if (signed === null) return null
    const path = listPath(kind, repo, text)
    const known = this.lists.get(path, this.now())
    if (known !== undefined) return known
    const items = parseList(await this.get(path, signed, signal), kind)
    this.lists.set(path, items, this.now())
    return items
  }

  /** Who is signed in, for "assigned to me first"; null when nobody is. */
  async me(): Promise<string | null> {
    return (await this.session(false))?.login ?? null
  }

  /** An issue's or pull request's text for a chip; null when it cannot be read. */
  async text(kind: GithubKind, repo: string, number: number): Promise<string | null> {
    const signed = await this.session(false)
    const signal = AbortSignal.timeout(TEXT_TIMEOUT_MS)
    const item = parseItem(await this.get(`/repos/${repo}/issues/${number}`, signed, signal))
    if (item === null) return null
    const comments = parseComments(
      await this.get(`/repos/${repo}/issues/${number}/comments?per_page=100`, signed, signal),
    )
    const files =
      kind === 'pulls'
        ? parseFiles(
            await this.get(`/repos/${repo}/pulls/${number}/files?per_page=100`, signed, signal),
          )
        : null
    return itemText(repo, { ...item, pull: kind === 'pulls' }, { comments, files })
  }

  private async get(path: string, signed: Signed | null, signal: AbortSignal): Promise<unknown> {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'localix-acp-client',
      ...(signed === null ? {} : { Authorization: `Bearer ${signed.token}` }),
    }
    const response = await fetch(`${API}${path}`, { headers, signal })
    if (!response.ok)
      throw new Error(`GitHub answered ${response.status} for ${path.split('?')[0] ?? path}`)
    const body: unknown = await response.json()
    return body
  }
}
