/**
 * Terminals a tool runs: `terminal_update` (its command, folder, output so far, exit) and
 * `terminal_output_chunk` (more output) into the terminal body of the tool that shows it, the
 * output kept to its last 256 KiB. A terminal heard of before any tool shows it waits as an
 * orphan until one does. One that exits is no longer background work.
 */
import type { BackgroundKind, SessionId, ToolItem } from '@localix-code/contracts'

import { decodeOutput } from './bytes.ts'
import type { Folds } from './fold-types.ts'
import type { TerminalBody } from './state.ts'
import { without } from './state.ts'
import { blankTerminal, bounded, MAX_TERMINAL } from './tool-content.ts'
import type { Tx } from './tx.ts'
import { emit, findItem, liveOf, put, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { child, metaOf, num, str } from './wire.ts'

interface Place {
  readonly tool: ToolItem | null
  readonly body: TerminalBody
}

function place(tx: Tx, session: SessionId, terminal: string): Place {
  const live = liveOf(tx, session)
  const toolId = live?.terminals[terminal]
  const item = toolId ? findItem(tx, session, toolId) : undefined
  const tool = item && 'tool' in item ? item : null
  const shown = tool?.body.find(
    (entry): entry is TerminalBody => 'terminal' in entry && entry.terminal === terminal,
  )
  return { tool, body: shown ?? live?.orphans[terminal] ?? blankTerminal(terminal) }
}

const MAX_ORPHANS = 64

function boundedOrphans(
  record: Readonly<Record<string, TerminalBody>>,
): Readonly<Record<string, TerminalBody>> {
  const keys = Object.keys(record)
  if (keys.length <= MAX_ORPHANS) return record
  const kept: Record<string, TerminalBody> = {}
  for (const key of keys.slice(keys.length - MAX_ORPHANS)) {
    const body = record[key]
    if (body !== undefined) kept[key] = body
  }
  return kept
}

/** Some of the terminal's output was left with the daemon: the call that shows it says so. */
function leftAway(tx: Tx, session: SessionId, terminal: string): void {
  const { tool } = place(tx, session, terminal)
  if (tool) return put(tx, session, { ...tool, rest: 'away' })
  setLive(tx, session, (live) => ({ partOrphans: { ...live.partOrphans, [terminal]: true } }))
}

function store(tx: Tx, session: SessionId, { tool, body }: Place): void {
  if (!tool) {
    return setLive(tx, session, (live) => ({
      orphans: boundedOrphans({ ...live.orphans, [body.terminal]: body }),
    }))
  }
  const next = tool.body.map((entry) =>
    'terminal' in entry && entry.terminal === body.terminal ? body : entry,
  )
  put(tx, session, { ...tool, body: next })
}

/** A piece of a terminal's output; `carry` joins it to what the last chunk left unfinished. */
interface Chunk {
  readonly terminal: string
  readonly data: string
  readonly carry: boolean
}

/** The text of a piece of output, after what the terminal's last chunk left unfinished. */
function read(tx: Tx, session: SessionId, { terminal, data, carry }: Chunk): string {
  const tails = liveOf(tx, session)?.tails ?? {}
  const { text, rest } = decodeOutput(data, carry ? (tails[terminal] ?? []) : [])
  if (rest.length > 0) {
    setLive(tx, session, (live) => ({ tails: { ...live.tails, [terminal]: rest } }))
  } else if (terminal in tails) {
    setLive(tx, session, (live) => ({ tails: without(live.tails, terminal) }))
  }
  return text
}

function updated(body: TerminalBody, update: Obj, output: string | null): TerminalBody {
  const exit = child(update, 'exitStatus')
  return {
    ...body,
    command: str(update, 'command') ?? body.command,
    cwd: str(update, 'cwd') ?? body.cwd,
    output: output === null ? body.output : bounded(output),
    exit: exit ? { code: num(exit, 'exitCode'), signal: str(exit, 'signal') } : body.exit,
  }
}

/** Work kinds a terminal's id names. */
const TERMINAL_WORK: { readonly [K in BackgroundKind]: boolean } = {
  terminal: true,
  tool: false,
  subagent: false,
}

function nextStoppable(
  stoppable: Readonly<Record<string, boolean>>,
  terminal: string,
  capabilities: Obj | null,
  exited: boolean,
): Readonly<Record<string, boolean>> {
  if (exited) return terminal in stoppable ? without(stoppable, terminal) : stoppable
  if (capabilities) return { ...stoppable, [terminal]: 'cancel' in capabilities }
  return stoppable
}

/** Whether it can be stopped alone, kept; an exit ends it as background work. */
function work(tx: Tx, session: SessionId, terminal: string, update: Obj): void {
  const capabilities = child(update, 'capabilities')
  const exited = child(update, 'exitStatus') !== null
  setLive(tx, session, (live) => ({
    stoppable: nextStoppable(live.stoppable, terminal, capabilities, exited),
    tails: exited && terminal in live.tails ? without(live.tails, terminal) : live.tails,
    background: exited
      ? live.background.filter((entry) => !(entry.id === terminal && TERMINAL_WORK[entry.kind]))
      : live.background,
  }))
}

export const FOLD_TERMINALS: Folds<'terminal_update' | 'terminal_output_chunk'> = {
  terminal_update: (tx, ctx, update) => {
    const terminal = str(update, 'terminalId')
    if (terminal === null) return
    const data = str(child(update, 'output'), 'data')
    const output = data === null ? null : read(tx, ctx.session, { terminal, data, carry: false })
    const at = place(tx, ctx.session, terminal)
    store(tx, ctx.session, { tool: at.tool, body: updated(at.body, update, output) })
    work(tx, ctx.session, terminal, update)
    if (metaOf('TerminalUpdate', update, 'ai.localix/left')) leftAway(tx, ctx.session, terminal)
  },
  terminal_output_chunk: (tx, ctx, update) => {
    const terminal = str(update, 'terminalId')
    const raw = str(update, 'data')
    if (terminal === null || raw === null || raw.length === 0) return
    if (metaOf('TerminalOutputChunk', update, 'ai.localix/left'))
      leftAway(tx, ctx.session, terminal)
    const data = read(tx, ctx.session, { terminal, data: raw, carry: true })
    if (data.length === 0) return
    const at = place(tx, ctx.session, terminal)
    if (at.tool && at.body.output.length + data.length <= MAX_TERMINAL) {
      return emit(tx, {
        op: 'item.append',
        session: ctx.session,
        id: at.tool.id,
        text: data,
        terminal,
      })
    }
    store(tx, ctx.session, {
      tool: at.tool,
      body: { ...at.body, output: bounded(at.body.output + data) },
    })
  },
}
