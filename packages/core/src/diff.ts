/**
 * Tools' change to one file in the editor's diff view: one tool's, or a turn's to that file. The
 * file is read as it is now (`read`, answered by `file`) and shown from before the first of the
 * tools to after the last (`steps.ts`): a landed change is undone, a pending one (the tool
 * running, or a permission open on it) applied. When a patch no longer applies, the first
 * patch's own old lines and the last one's new lines are shown instead.
 */
import type { CoreIntent } from '@localix-code/contracts'

import { baseName } from './content.ts'
import { readFile } from './reads.ts'
import type { FileChange, Step } from './state.ts'
import { sides, span, stepsOf, toolTitle } from './steps.ts'
import type { Tx } from './tx.ts'
import { effect, log } from './tx.ts'

export function onDiffOpen(tx: Tx, intent: Extract<CoreIntent, { type: 'diff.open' }>): void {
  const change: FileChange = { session: intent.session, path: intent.path, tools: intent.tools }
  if (stepsOf(tx, change).length === 0) {
    return log(tx, 'info', `no patch of ${intent.path} to show in a diff`)
  }
  readFile(tx, intent.path, { kind: 'diff', ...change })
}

function titleOf(tx: Tx, change: FileChange, steps: readonly Step[]): string {
  const [only] = steps
  const title = only && steps.length === 1 ? toolTitle(tx, change.session, only.tool) : null
  const which = steps.length > 1 ? `${steps.length} changes` : title
  return `${baseName(change.path)}${which ? ` (${which})` : ''}`
}

/** The file read for the diff view came back: the diff is opened. */
export function showDiff(tx: Tx, change: FileChange, text: string | null): void {
  const steps = stepsOf(tx, change)
  const first = steps.at(0)
  const last = steps.at(-1)
  if (!first || !last) return
  const pair = span(text ?? '', steps)
  if (!pair) log(tx, 'info', `the patch of ${change.path} no longer applies; showing its hunks`)
  const shown = pair ?? { before: sides(first.patch).before, after: sides(last.patch).after }
  effect(tx, { kind: 'diff', path: change.path, title: titleOf(tx, change, steps), ...shown })
}
