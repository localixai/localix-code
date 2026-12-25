/**
 * A chat's queue as localixd keeps it (`_ai.localix/queue/*`): shown as it was last told, whole,
 * in the answer that opens the chat and in each change after, and changed only by asking
 * (`queue-ask.ts`). Nothing of it is kept here that localixd did not say, but for the prompts still
 * on their way to it (`outgoing.ts`), which stand at its end until it says it has them.
 *
 * A prompt on its way to the agent is shown in the transcript at once, as sent, and confirmed by
 * its echo (`fold-text.ts`); one shown so that waits after all moves into the queue.
 */
import type { Queue, QueuedPrompt as Told } from '@localix-ai/localixd-sdk'
import type { PromptKey, QueuedPrompt, SessionId } from '@localix-code/contracts'
import { HELD_REASONS, itemId, promptKey, QUEUED_STATES } from '@localix-code/contracts'

import { blocksOf, partOf } from './content.ts'
import { describe, refusedPrompt } from './errors.ts'
import { draftOf } from './queue-draft.ts'
import type { Block, Outgoing } from './queue-types.ts'
import type { Live } from './state.ts'
import { turnOf, UNDER_WAY } from './turn.ts'
import type { Tx } from './tx.ts'
import { emit, findItem, liveOf, meta, own, put, setLive } from './tx.ts'
import { within } from './wire.ts'

/** Where a prompt stands that is on its way to the agent. */
const ON_ITS_WAY = 'sending'
/** Where one stands that is in the queue no more. */
const GONE: ReadonlySet<string> = new Set(['sent', 'removed'])

const partsOf = (blocks: readonly Block[]) => blocks.flatMap((block) => partOf(block) ?? [])

/** Whether all the prompt carries can come back into the field. */
function editable(blocks: readonly Block[]): boolean {
  const parts = partsOf(blocks)
  return parts.length === blocks.length && draftOf(parts) !== null
}

function rowOf(told: Told, key: PromptKey): QueuedPrompt {
  return {
    key,
    parts: partsOf(told.prompt),
    state: within(QUEUED_STATES, told.state, 'waiting'),
    editable: editable(told.prompt),
  }
}

/** A prompt localixd has not said it has: nothing can be asked of it yet. */
const puttingRow = ({ key, parts }: Outgoing): QueuedPrompt => ({
  key,
  parts,
  state: 'putting',
  editable: false,
})

/** The prompts told, each with its key as the view names it. */
const toldOf = (live: Live) =>
  live.queue.prompts.flatMap((told) => {
    const key = promptKey(told.key)
    return key === null ? [] : [{ key, told }]
  })

/** Shows a prompt on its way to the agent as sent, unless it is shown or its echo came already. */
function showSent(tx: Tx, session: SessionId, key: PromptKey, told: Told | null): void {
  const live = liveOf(tx, session)
  if (!live || live.heard.includes(key)) return
  const outgoing = live.outgoing.find((each) => each.key === key)
  const id = own(itemId, key)
  if (!live.sent.includes(key)) {
    const light = told?.left !== undefined && !outgoing
    setLive(tx, session, () => ({
      sent: [...live.sent, key],
      ...(light ? { light: [...live.light, key] } : {}),
    }))
  }
  if (findItem(tx, session, id)) return
  const all = outgoing?.parts ?? partsOf(told?.prompt ?? [])
  // A picture localixd left the data of is shown once its echo brings it.
  const parts = all.filter((part) => !('mime' in part) || part.data !== '')
  put(tx, session, { kind: 'user', id, parts, at: tx.now, echo: 'sent', subagent: null })
}

/** Takes back a prompt shown as sent that was not. */
function unsend(tx: Tx, session: SessionId, key: PromptKey): void {
  const id = own(itemId, key)
  const item = findItem(tx, session, id)
  if (item && 'echo' in item && item.echo === 'sent') emit(tx, { op: 'item.remove', session, id })
  setLive(tx, session, (live) => ({
    sent: live.sent.filter((sent) => sent !== key),
    light: live.light.filter((light) => light !== key),
  }))
}

/** Whether the chat's own turn runs or asks, or a prompt shown as sent begins one. */
export function busyNow(tx: Tx, session: SessionId): boolean {
  const turn = turnOf(tx, session)
  const sent = liveOf(tx, session)?.sent.length ?? 0
  return sent > 0 || (turn ? UNDER_WAY[turn.state] : false)
}

/** Whether a prompt written now goes at once, as far as this client was told. */
export function goesAtOnce(tx: Tx, session: SessionId, busy: boolean): boolean {
  const live = liveOf(tx, session)
  return (
    !busy && live !== undefined && live.queue.prompts.length === 0 && live.outgoing.length === 0
  )
}

/** Shows a prompt of this page as sent before localixd says so. */
export function sentAhead(tx: Tx, session: SessionId, key: PromptKey): void {
  showSent(tx, session, key, null)
}

/** The queue and what is on its way, shown as they stand. */
export function showQueue(tx: Tx, session: SessionId): void {
  const before = liveOf(tx, session)
  if (!before) return
  const told = toldOf(before)
  const going = new Set(
    told.filter(({ told: each }) => each.state === ON_ITS_WAY).map((e) => e.key),
  )
  const outgoing = new Set(before.outgoing.map((each) => each.key))
  const known = new Set(told.map(({ key }) => key))
  for (const key of before.sent) {
    // Still on its way to localixd: it stays, also when a page took the place of the chat.
    if (outgoing.has(key) && !known.has(key)) showSent(tx, session, key, null)
    else if (!going.has(key)) unsend(tx, session, key)
  }
  for (const { key, told: each } of told) if (going.has(key)) showSent(tx, session, key, each)
  const live = liveOf(tx, session) ?? before
  const waiting = told
    .filter(({ key }) => !going.has(key))
    .map((each) => rowOf(each.told, each.key))
  const putting = live.outgoing.filter(({ key }) => !known.has(key) && !live.sent.includes(key))
  const held = live.queue.held
  const queueHeld = held ? within(HELD_REASONS, held.reason, 'cancelled') : null
  meta(tx, session, { queue: [...waiting, ...putting.map(puttingRow)], queueHeld })
}

/** What a Stop was for is over: neither it nor one said before a prompt on its way is told again. */
export function stopOver(tx: Tx, session: SessionId): void {
  setLive(tx, session, (live) => ({
    cancelled: false,
    outgoing: live.outgoing.map((each) => (each.stop ? { ...each, stop: false } : each)),
  }))
}

/** localixd told the chat's queue: null when nothing waits in it. */
export function onQueue(tx: Tx, session: SessionId, queue: Queue | null): void {
  if (!liveOf(tx, session)) return
  setLive(tx, session, () => ({ queue: queue ?? { prompts: [], stands: 0 } }))
  showQueue(tx, session)
  // It stands and nothing runs: a prompt stopped before the agent had it ends no turn to say so.
  if (queue?.held && !busyNow(tx, session)) stopOver(tx, session)
  const error = queue?.held?.error
  const said = error ? describe({ ...error, data: error.data ?? null }) : null
  if (error && said !== liveOf(tx, session)?.refusal)
    refusedPrompt(tx, session, { ...error, data: error.data ?? null })
  setLive(tx, session, () => ({ refusal: said }))
}

/**
 * localixd has the prompt `each` put. Its place is told with the change that follows; until then it
 * stands in the queue as the answer says, so it is never nowhere.
 */
export function tookPut(tx: Tx, session: SessionId, each: Outgoing, state: string): void {
  setLive(tx, session, (live) => {
    const there = GONE.has(state) || live.queue.prompts.some((told) => told.key === each.key)
    if (there) return {}
    const prompt = blocksOf(each.parts) as Told['prompt']
    const told: Told = { key: each.key, prompt, at: tx.now, state }
    return { queue: { ...live.queue, prompts: [...live.queue.prompts, told] } }
  })
  showQueue(tx, session)
}
