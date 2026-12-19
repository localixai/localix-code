/**
 * Tools' change to one file in the editor's diff view: one tool's, or a turn's to that file. The
 * file is read as it is now (`read`, answered by `file`) and shown from before the first of the
 * tools to after the last (`steps.ts`): a landed change is undone, a pending one (the tool
 * running, or a permission open on it) applied. When a patch no longer applies, the first
 * patch's own old lines and the last one's new lines are shown instead.
 */
import type { CoreIntent, DiffFile } from '@localix-code/contracts'

import { baseName } from './content.ts'
import { readFile } from './reads.ts'
import type { Sides } from './steps.ts'
import { sides, span, stepsOf, toolTitle } from './steps.ts'
import type { FileChange, Step } from './state.ts'
import type { Tx } from './tx.ts'
import { effect, log } from './tx.ts'

const hunkText = (
  file: DiffFile,
  keep: (line: DiffFile['hunks'][number]['lines'][number]) => boolean,
): string =>
  file.hunks
    .flatMap((hunk) => hunk.lines)
    .filter(keep)
    .map((line) => `${line.text}\n`)
    .join('')

/** Fallback sides from diff hunks already shown on tool items when `live.patches` has none. */
function bodySides(tx: Tx, change: FileChange): Sides | null {
  const items = tx.state.view.open[change.session]?.items ?? []
  const files: DiffFile[] = []
  for (const id of change.tools) {
    const item = items.find((each) => each.id === id)
    if (!item || !('body' in item)) continue
    for (const body of item.body) {
      if (!('files' in body)) continue
      for (const file of body.files) {
        if (file.path === change.path && file.hunks.length > 0) files.push(file)
      }
    }
  }
  const first = files.at(0)
  const last = files.at(-1)
  if (!first || !last) return null
  return {
    before: hunkText(first, (line) => line.old !== null),
    after: hunkText(last, (line) => line.new !== null),
  }
}

export function onDiffOpen(tx: Tx, intent: Extract<CoreIntent, { type: 'diff.open' }>): void {
  const change: FileChange = { session: intent.session, path: intent.path, tools: intent.tools }
  if (stepsOf(tx, change).length === 0) {
    const fallback = bodySides(tx, change)
    if (fallback === null) return log(tx, 'info', `no patch of ${intent.path} to show in a diff`)
    return effect(tx, {
      kind: 'diff',
      path: change.path,
      title: baseName(change.path),
      ...fallback,
    })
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
