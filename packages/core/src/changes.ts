/**
 * Several tools' changes (a turn's, or one tool's) in one diff editor. Every file they touched is
 * read once as it is now; its changes are put in the order the tools ran, the landed ones undone
 * back to the file before them and the pending ones applied forward to the file after them, as
 * the diff view does (`steps.ts`). A file whose patches no longer apply shows each
 * patch's own hunks instead. When the last file is read, one `changes` effect opens them all.
 */
import type { CoreIntent, ItemId, SessionId } from '@localix-code/contracts'

import { nextSeq, readFile } from './reads.ts'
import type { Review } from './state.ts'
import { without } from './state.ts'
import type { Sides } from './steps.ts'
import { filesOf, inOrder, sides, span, toolTitle } from './steps.ts'
import type { Tx } from './tx.ts'
import { effect, log } from './tx.ts'

function titleOf(tx: Tx, session: SessionId, tools: readonly ItemId[]): string {
  const [only] = tools
  if (tools.length === 1 && only) return toolTitle(tx, session, only) ?? 'Changes'
  const title = tx.state.view.open[session]?.title
  return title ? `Changes in ${title}` : 'Changes'
}

export function onChangesOpen(tx: Tx, intent: Extract<CoreIntent, { type: 'changes.open' }>): void {
  const tools = inOrder(tx, intent.session, intent.tools)
  const files = filesOf(tx, intent.session, tools)
  if (files.length === 0) return log(tx, 'info', 'no changes of these tools to show')
  const review = nextSeq(tx)
  const opened: Review = {
    title: titleOf(tx, intent.session, tools),
    files,
    texts: {},
    waiting: files.length,
  }
  tx.state = { ...tx.state, reviews: { ...tx.state.reviews, [review]: opened } }
  files.forEach((file, index) => readFile(tx, file.path, { kind: 'review', review, index }))
}

type Shown = { readonly path: string } & Sides

function shownOf(tx: Tx, file: Review['files'][number], now: string): Shown[] {
  const whole = span(now, file.steps)
  if (whole) return [{ path: file.path, ...whole }]
  log(tx, 'info', `the patches of ${file.path} no longer apply; showing their hunks`)
  return file.steps.map((step) => ({ path: file.path, ...sides(step.patch) }))
}

/** One file of a review came back; the last one opens the review. */
export function reviewRead(tx: Tx, review: number, index: number, text: string | null): void {
  const open = tx.state.reviews[review]
  if (!open) return log(tx, 'debug', `a file answer to no review (${review})`)
  const next: Review = {
    ...open,
    texts: { ...open.texts, [index]: text ?? '' },
    waiting: open.waiting - 1,
  }
  if (next.waiting > 0) {
    tx.state = { ...tx.state, reviews: { ...tx.state.reviews, [review]: next } }
    return
  }
  tx.state = { ...tx.state, reviews: without(tx.state.reviews, review) }
  const files = next.files.flatMap((file, at) => shownOf(tx, file, next.texts[at] ?? ''))
  effect(tx, { kind: 'changes', title: next.title, files })
}
