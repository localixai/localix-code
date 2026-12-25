/**
 * The one fact at the end of a call's line: how it failed, that it was stopped, the lines it
 * changed, or how long it took. One at a time, the one a person looks for first.
 */
import type { ToolItem, ToolStatus } from '@localix-code/contracts'

import { toolElapsed } from './tool-face.ts'

export type StepFact =
  | { readonly kind: 'failed'; readonly words: string }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'changed'; readonly added: number; readonly removed: number }
  | { readonly kind: 'time'; readonly ms: number }

/** How a command ended when it ended badly: its code, or the signal that ended it. */
function badExit(tool: ToolItem): string | null {
  for (const body of tool.body) {
    const exit = 'exit' in body ? body.exit : null
    if (exit === null || (exit.code === 0 && exit.signal === null)) continue
    return exit.signal ?? `Exit ${exit.code ?? '?'}`
  }
  return null
}

function changed(tool: ToolItem): StepFact | null {
  const files = tool.body.flatMap((body) => ('files' in body ? body.files : []))
  const added = files.reduce((sum, file) => sum + file.added, 0)
  const removed = files.reduce((sum, file) => sum + file.removed, 0)
  return added + removed > 0 ? { kind: 'changed', added, removed } : null
}

/** What a call's own end says, before anything it did: nothing while it works, or once it is done. */
const ENDS: { readonly [S in ToolStatus]: StepFact | null } = {
  pending: null,
  running: null,
  paused: null,
  completed: null,
  failed: { kind: 'failed', words: 'Failed' },
  cancelled: { kind: 'stopped' },
}

export function stepFact(tool: ToolItem): StepFact | null {
  const exit = badExit(tool)
  if (exit !== null) return { kind: 'failed', words: exit }
  const ms = toolElapsed(tool)
  return ENDS[tool.status] ?? changed(tool) ?? (ms >= 1000 ? { kind: 'time', ms } : null)
}
