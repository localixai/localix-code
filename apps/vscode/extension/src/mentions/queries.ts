/**
 * The `@` queries of each page: a newer query cancels the page's older one, and every query is
 * answered, whatever happens, so the list can never wait forever: a failure answers no rows,
 * marked partial, and is logged. Each query's time and counts go to the log at debug level.
 */
import type { HostMessage, ViewId } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import type { Found } from './level-types.ts'

export type Search = (
  text: string,
  scope: string | null,
  token: vscode.CancellationToken,
) => Promise<Found>

export class MentionQueries {
  private readonly running = new Map<ViewId, vscode.CancellationTokenSource>()

  constructor(
    private readonly search: Search,
    private readonly answer: (view: ViewId, message: HostMessage) => void,
    private readonly log: Log,
  ) {}

  query(view: ViewId, query: number, text: string, scope: string | null): void {
    this.running.get(view)?.cancel()
    const source = new vscode.CancellationTokenSource()
    this.running.set(view, source)
    void this.run(view, { query, text, scope }, source)
  }

  private async run(
    view: ViewId,
    asked: { readonly query: number; readonly text: string; readonly scope: string | null },
    source: vscode.CancellationTokenSource,
  ): Promise<void> {
    const { query, text, scope } = asked
    const started = performance.now()
    let found: Found = { results: [], crumbs: [], partial: true }
    try {
      found = await this.search(text, scope, source.token)
    } catch (error) {
      this.log.error(`@ query ${query} ("${text}" in ${scope ?? 'top'}): ${describeError(error)}`)
    } finally {
      if (this.running.get(view) === source) this.running.delete(view)
      source.dispose()
      const ms = Math.round(performance.now() - started)
      this.log.debug(
        `@ query ${query} ("${text}"): ${found.results.length} rows in ${ms} ms${found.partial ? ', partial' : ''}`,
      )
      const { results, crumbs, partial } = found
      this.answer(view, { type: 'mentions', query, results, crumbs, partial })
    }
  }
}
