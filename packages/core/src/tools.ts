/**
 * Tool calls: `tool_call_update` creates the item or merges into it by its tool call id, its
 * kind and status mapped onto the view model's closed sets (an unknown kind is `other`, an
 * unknown status `running`); `tool_call_content_chunk` adds to its body. Terminals it shows and
 * the patches of its diffs are remembered for the terminal updates and the diff view.
 */
import type { ItemId, SessionId, ToolBody, ToolItem, ToolStatus } from '@localix-code/contracts'
import { itemId, TOOL_KINDS } from '@localix-code/contracts'
import type { PatchFile } from '@localix-code/patch'

import type { Ctx, Folds } from './fold-types.ts'
import type { TerminalBody } from './state.ts'
import { without } from './state.ts'
import type { Shown } from './tool-content.ts'
import { blankTerminal, shownOf } from './tool-content.ts'
import type { Tx } from './tx.ts'
import { findItem, liveOf, put, setLive } from './tx.ts'
import { subagentOf } from './subagents.ts'
import { movedOn } from './fold-turn.ts'
import type { Obj } from './wire.ts'
import { child, list, num, pretty, str, within } from './wire.ts'

const STATUS: Readonly<Record<string, ToolStatus>> = {
  pending: 'pending',
  in_progress: 'running',
  paused: 'paused',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
}

/** Whether a status is the end of the call. */
export const DONE: { readonly [K in ToolStatus]: boolean } = {
  pending: false,
  running: false,
  paused: false,
  completed: true,
  failed: true,
  cancelled: true,
}

function blank(id: ItemId, at: number | null): ToolItem {
  return {
    kind: 'tool',
    id,
    title: '',
    tool: 'other',
    status: 'pending',
    body: [],
    locations: [],
    input: null,
    output: null,
    cancellable: false,
    parent: null,
    subagent: null,
    startedAt: at,
    endedAt: null,
  }
}

function toolOf(tx: Tx, session: SessionId, id: ItemId, at: number | null): ToolItem {
  const prior = findItem(tx, session, id)
  return prior && 'tool' in prior ? prior : blank(id, at)
}

/** A terminal body as known so far: in the tool already, heard of before, or new. */
function terminalBody(tx: Tx, session: SessionId, prior: readonly ToolBody[], id: string) {
  const shown = prior.find(
    (entry): entry is TerminalBody => 'terminal' in entry && entry.terminal === id,
  )
  return shown ?? liveOf(tx, session)?.orphans[id] ?? blankTerminal(id)
}

/** Maximum parsed file patches retained per open session. */
const MAX_PATCHES = 200

function cappedPatches(
  prior: Readonly<Record<string, PatchFile>>,
  added: Readonly<Record<string, PatchFile>>,
): Readonly<Record<string, PatchFile>> {
  const next: Record<string, PatchFile> = { ...prior }
  for (const [key, patch] of Object.entries(added)) {
    delete next[key]
    next[key] = patch
  }
  const keys = Object.keys(next)
  if (keys.length <= MAX_PATCHES) return next
  const kept: Record<string, PatchFile> = {}
  for (const key of keys.slice(keys.length - MAX_PATCHES)) {
    const patch = next[key]
    if (patch !== undefined) kept[key] = patch
  }
  return kept
}

/** Bodies shown by the tool: terminals keep their output, patches and terminals are remembered. */
function adopt(
  tx: Tx,
  { session, tool }: { readonly session: SessionId; readonly tool: ItemId },
  shown: readonly Shown[],
  prior: readonly ToolBody[],
) {
  const patches: Record<string, PatchFile> = {}
  const terminals: string[] = []
  const body = shown.map(({ body: entry, patches: own }) => {
    for (const [path, patch] of Object.entries(own)) patches[`${tool}\u0000${path}`] = patch
    if (!('terminal' in entry)) return entry
    terminals.push(entry.terminal)
    return terminalBody(tx, session, prior, entry.terminal)
  })
  setLive(tx, session, (live) => ({
    patches: cappedPatches(live.patches, patches),
    terminals: { ...live.terminals, ...Object.fromEntries(terminals.map((id) => [id, tool])) },
    orphans: terminals.reduce((left, id) => without(left, id), live.orphans),
  }))
  return body
}

/** The tool call it runs under and the subagent that made it, from the update's own `_meta`. */
/**
 * Who made the call: a marked subagent names its launching call as the parent; a subagent session
 * (`made`, the session the update came on) has none, the call is simply its.
 */
function lineageOf(
  prior: ToolItem,
  update: Obj,
  made: string | null,
): Pick<ToolItem, 'parent' | 'subagent'> {
  const parent = subagentOf(update)
  if (parent === null) return { parent: prior.parent, subagent: prior.subagent ?? made }
  return { parent: itemId(parent), subagent: prior.subagent ?? parent }
}

function merged(prior: ToolItem, update: Obj, at: number | null, made: string | null): ToolItem {
  const status =
    STATUS[str(update, 'status') ?? ''] ?? (update['status'] ? 'running' : prior.status)
  const kind = str(update, 'kind')
  const capabilities = child(update, 'capabilities')
  const locations =
    'locations' in update
      ? list(update, 'locations').flatMap((place) => {
          const path = str(place, 'path')
          return path === null ? [] : [{ path, line: num(place, 'line') }]
        })
      : prior.locations
  return {
    ...prior,
    title: str(update, 'title') ?? str(update, 'name') ?? prior.title,
    tool: kind === null ? prior.tool : within(TOOL_KINDS, kind, 'other'),
    status,
    locations,
    input: 'rawInput' in update ? pretty(update['rawInput']) : prior.input,
    output: 'rawOutput' in update ? pretty(update['rawOutput']) : prior.output,
    cancellable: DONE[status] ? false : capabilities ? 'cancel' in capabilities : prior.cancellable,
    ...lineageOf(prior, update, made),
    endedAt: DONE[status] && !DONE[prior.status] ? at : prior.endedAt,
  }
}

/** A tool call created or merged; also how a permission's tool call is shown. */
export function mergeTool(
  tx: Tx,
  ctx: Pick<Ctx, 'session' | 'at' | 'subagent'>,
  update: Obj,
): ItemId | null {
  const id = itemId(str(update, 'toolCallId') ?? '')
  if (!id) return null
  // A tool call begun: what the agent said before it is done; a later update of it ends nothing.
  if (!findItem(tx, ctx.session, id)) movedOn(tx, ctx, id)
  const prior = toolOf(tx, ctx.session, id, ctx.at)
  const next = merged(prior, update, ctx.at, ctx.subagent)
  const content = Array.isArray(update['content'])
    ? list(update, 'content').flatMap((entry) => shownOf(entry) ?? [])
    : null
  const body = content
    ? adopt(tx, { session: ctx.session, tool: id }, content, prior.body)
    : prior.body
  put(tx, ctx.session, { ...next, body })
  return id
}

function appendBody(prior: readonly ToolBody[], next: ToolBody): ToolBody[] {
  const last = prior.at(-1)
  if (last && 'markdown' in last && 'markdown' in next) {
    return [...prior.slice(0, -1), { kind: 'text', markdown: last.markdown + next.markdown }]
  }
  const known =
    'terminal' in next &&
    prior.some((entry) => 'terminal' in entry && entry.terminal === next.terminal)
  return known ? [...prior] : [...prior, next]
}

export const FOLD_TOOLS: Folds<'tool_call_update' | 'tool_call_content_chunk'> = {
  tool_call_update: (tx, ctx, update) => void mergeTool(tx, ctx, update),
  tool_call_content_chunk: (tx, ctx, update) => {
    const id = itemId(str(update, 'toolCallId') ?? '')
    const content = child(update, 'content')
    const shown = content ? shownOf(content) : null
    if (!id || !shown) return
    const prior = toolOf(tx, ctx.session, id, ctx.at)
    const [entry] = adopt(tx, { session: ctx.session, tool: id }, [shown], prior.body)
    if (entry) put(tx, ctx.session, { ...prior, body: appendBody(prior.body, entry) })
  },
}
