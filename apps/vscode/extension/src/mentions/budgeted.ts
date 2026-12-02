/**
 * A slow source of the `@` list run within its time budget: cancelled when a newer query comes
 * or the budget runs out, its rows left out then (the answer marked partial), its failure logged
 * unless it was cancelled. The list always answers.
 */
import type { Suggestion } from '@localix-code/contracts'
import * as vscode from 'vscode'

import type { Log } from '@localix-code/runtime'
import { describeError } from '@localix-code/runtime'
import { withinBudget } from './budget.ts'

export const SLOW_BUDGET_MS = 1500

export interface Slow {
  readonly rows: readonly Suggestion[]
  readonly late: boolean
}

export async function budgeted(
  what: string,
  work: (token: vscode.CancellationToken) => Promise<readonly Suggestion[]>,
  context: { readonly token: vscode.CancellationToken; readonly log: Log },
): Promise<Slow> {
  const { token, log } = context
  const source = new vscode.CancellationTokenSource()
  const linked = token.onCancellationRequested(() => source.cancel())
  try {
    const done = await withinBudget(work(source.token), SLOW_BUDGET_MS, () => source.cancel())
    if (done === null) log.debug(`@ ${what}: no answer within ${SLOW_BUDGET_MS} ms`)
    return done === null ? { rows: [], late: true } : { rows: done.value, late: false }
  } catch (error) {
    // A cancelled or failed source leaves its rows out; the list still answers, marked partial.
    if (!token.isCancellationRequested) log.warn(`@ ${what}: ${describeError(error)}`)
    return { rows: [], late: true }
  } finally {
    linked.dispose()
    source.dispose()
  }
}
