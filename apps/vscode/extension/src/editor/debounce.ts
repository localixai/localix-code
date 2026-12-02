/**
 * The implicit context's settling, pure over an injected scheduler: each change replaces the one
 * pending timeout (never a periodic timer, S9), and when it fires the latest value is delivered
 * only if it differs from the one delivered last, so moving the caret inside a line or
 * re-focusing the same editor posts nothing. The files active this run are kept newest first.
 */
import type { ActiveEditor } from '@localix-code/contracts'

import type { Scheduler } from '../mentions/budget.ts'
import { realScheduler } from '../mentions/budget.ts'

const EDITOR_SETTLE_MS = 250
const MAX_RECENT = 20

/** `path` moved to the front of `list` (the files active this run), at most `max` kept. */
export function pushRecent(
  list: readonly string[],
  path: string,
  max: number = MAX_RECENT,
): string[] {
  return [path, ...list.filter((entry) => entry !== path)].slice(0, max)
}

function sameEditor(a: ActiveEditor | null, b: ActiveEditor | null): boolean {
  if (a === null || b === null) return a === b
  return (
    a.path === b.path &&
    a.language === b.language &&
    a.selection?.start === b.selection?.start &&
    a.selection?.end === b.selection?.end
  )
}

export class EditorSettle {
  private cancel: (() => void) | null = null
  private delivered: ActiveEditor | null = null

  constructor(
    private readonly deliver: (editor: ActiveEditor | null) => void,
    private readonly scheduler: Scheduler = realScheduler,
    private readonly ms: number = EDITOR_SETTLE_MS,
  ) {}

  /** The editor changed; `read` gives its state when the change has settled. */
  changed(read: () => ActiveEditor | null): void {
    this.cancel?.()
    this.cancel = this.scheduler.set(() => {
      this.cancel = null
      const editor = read()
      if (sameEditor(editor, this.delivered)) return
      this.delivered = editor
      this.deliver(editor)
    }, this.ms)
  }

  /** The last delivered state, for a page that just came up. */
  current(): ActiveEditor | null {
    return this.delivered
  }

  /** Takes the state at start as delivered, without posting: no page is up yet. */
  seed(editor: ActiveEditor | null): void {
    this.cancel?.()
    this.cancel = null
    this.delivered = editor
  }

  dispose(): void {
    this.cancel?.()
    this.cancel = null
  }
}
