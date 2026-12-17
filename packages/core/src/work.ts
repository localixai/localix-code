/**
 * Background work: what the agent keeps running after its turn (ACP v2 `state_update`
 * `background`, each list replacing the one before; a terminal that exits ends whatever the list
 * said), shown with its command or title, the last line it printed and whether it can be stopped
 * alone. The session's subagents and its work are derived from the core's marks after every step
 * and posted only when they changed (`refreshWork`).
 */
import type { KnownBackgroundWork } from '@localix-ai/localixd-sdk'
import { isKnownBackgroundWork } from '@localix-ai/localixd-sdk'
import type { BackgroundKind, BackgroundWork, SessionView, ToolItem } from '@localix-code/contracts'

import type { Live, WorkRef } from './state.ts'
import { subagentViews } from './subagents.ts'
import type { Tx } from './tx.ts'
import { meta } from './tx.ts'
import type { Obj } from './wire.ts'
import { knownTag, list, str } from './wire.ts'

/** ACP's work types: the view's kind, and the field naming its id. */
const TYPES: {
  readonly [K in KnownBackgroundWork['type']]: {
    readonly kind: BackgroundKind
    readonly key: string
  }
} = {
  terminal: { kind: 'terminal', key: 'terminalId' },
  tool_call: { kind: 'tool', key: 'toolCallId' },
  subagent: { kind: 'subagent', key: 'sessionId' },
}

/** The work a `state_update` lists; null when it lists none (keep what was). */
export function workOf(update: Obj): WorkRef[] | null {
  if (!Array.isArray(update['background'])) return null
  return list(update, 'background').flatMap((entry) => {
    const type = knownTag(entry, isKnownBackgroundWork, (known) => known.type)
    const known = type ? TYPES[type] : undefined
    const id = known ? str(entry, known.key) : null
    return known && id !== null ? [{ kind: known.kind, id }] : []
  })
}

const ESCAPES = new RegExp(
  `${String.fromCharCode(27)}(?:\\[[0-?]*[ -/]*[@-~]|\\][^\\u0007]*\\u0007|.)`,
  'g',
)

/** The last line a terminal printed that says something, its escape sequences taken out. */
function lastLineOf(output: string): string | null {
  const tail = output.length > 4096 ? output.slice(-4096) : output
  const lines = tail
    .replace(ESCAPES, '')
    .split(/\r?\n/)
    .map((line) => (line.split('\r').at(-1) ?? '').trim())
  return lines.findLast((line) => line.length > 0) ?? null
}

function toolAt(view: SessionView, id: string | null | undefined): ToolItem | null {
  const item = id ? view.items.find((entry) => entry.id === id) : undefined
  return item && 'tool' in item ? item : null
}

function terminalOutput(
  tool: ToolItem | null,
  live: Live,
  id: string,
): { command: string | null; output: string } | null {
  const body = tool?.body.find((entry) => 'terminal' in entry && entry.terminal === id)
  const shown = body && 'terminal' in body ? body : live.orphans[id]
  return shown ? { command: shown.command, output: shown.output } : null
}

const VIEWS: {
  readonly [K in BackgroundKind]: (view: SessionView, live: Live, id: string) => BackgroundWork
} = {
  terminal: (view, live, id) => {
    const tool = toolAt(view, live.terminals[id])
    const shown = terminalOutput(tool, live, id)
    return {
      kind: 'terminal',
      id,
      tool: tool?.id ?? null,
      title: shown?.command ?? tool?.title ?? '',
      lastLine: shown ? lastLineOf(shown.output) : null,
      stoppable: live.stoppable[id] ?? false,
      startedAt: tool?.startedAt ?? null,
    }
  },
  tool: (view, _live, id) => {
    const tool = toolAt(view, id)
    return {
      kind: 'tool',
      id,
      tool: tool?.id ?? null,
      title: tool?.title ?? '',
      lastLine: null,
      stoppable: tool?.cancellable ?? false,
      startedAt: tool?.startedAt ?? null,
    }
  },
  subagent: (_view, _live, id) => ({
    kind: 'subagent',
    id,
    tool: null,
    title: 'Subagent',
    lastLine: null,
    stoppable: false,
    startedAt: null,
  }),
}

/** Every open session's subagents and background work, posted where they changed. */
export function refreshWork(tx: Tx): void {
  if (!tx.workDirty) return
  for (const view of Object.values(tx.state.view.open)) {
    const live = tx.state.live[view.id]
    if (!live) continue
    if (Object.keys(live.marks).length === 0 && view.subagents.length === 0) {
      // Fast path when the session has never spawned a subagent.
    } else {
      const subagents = subagentViews(live, view.items, view.asks)
      if (JSON.stringify(subagents) !== JSON.stringify(view.subagents))
        meta(tx, view.id, { subagents })
    }
    if (live.background.length === 0 && view.background.length === 0) continue
    const background = live.background.map((work) => VIEWS[work.kind](view, live, work.id))
    if (JSON.stringify(background) !== JSON.stringify(view.background)) {
      meta(tx, view.id, { background })
    }
  }
}
