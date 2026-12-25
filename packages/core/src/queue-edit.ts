/**
 * A queued prompt taken back to edit, and the queue merged into one prompt. Both need the prompts
 * whole, and localixd tells the queue light, so what it left out is read first.
 *
 * To edit is to take out: the words go into the field only once localixd says it took the prompt out,
 * so what a person edits can never be sent as well. When the connection drops before that answer,
 * the prompt is taken out again on the next one, and an answer that it was taken out already is
 * this client's own doing, when it had asked. Merging is one put in the place of all, which localixd
 * takes whole or not at all, and once however often it is put. What a dropped connection left undone,
 * a read too, is asked for again on the next.
 */
import type { QueuePutParams } from '@localix-ai/localixd-sdk'
import type { PromptKey, SessionId, ViewId } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

import { partOf } from './content.ts'
import { describe, errorNotice, refused } from './errors.ts'
import type { CallError } from './link.ts'
import { isOpen, reopen } from './opening.ts'
import { draftOf } from './queue-draft.ts'
import type { Block, Taking } from './queue-types.ts'
import type { Tx } from './tx.ts'
import { call, liveOf, log, post, setLive } from './tx.ts'
import { bool, list, obj, str } from './wire.ts'

/**
 * What can be done with a prompt by where localixd says it stands: taken back, and merged. One that
 * may have been sent already can be taken back alone; one on its way, or in a state this client does
 * not know, neither.
 */
const CAN: Readonly<Record<string, { readonly take: boolean; readonly merge: boolean }>> = {
  waiting: { take: true, merge: true },
  unsure: { take: true, merge: false },
}

function read(tx: Tx, session: SessionId, key: PromptKey): void {
  if (!isOpen(tx, session)) return reopen(tx, session)
  const params = { sessionId: session, key }
  call(tx, '_ai.localix/queue/get', params, { kind: 'whole', session, key })
}

function takeOut(tx: Tx, session: SessionId, key: PromptKey): void {
  if (!isOpen(tx, session)) return reopen(tx, session)
  const params = { sessionId: session, key }
  call(tx, '_ai.localix/queue/remove', params, { kind: 'take', session, key })
  setLive(tx, session, (live) => ({
    taking: live.taking.map((each) => (each.key === key ? { ...each, asked: true } : each)),
  }))
}

/** The prompt as told, while it waits. */
function waiting(tx: Tx, session: SessionId, key: PromptKey) {
  const told = liveOf(tx, session)?.queue.prompts.find((each) => each.key === key)
  return told && CAN[told.state]?.take ? told : null
}

/** Takes a queued prompt back into the field of `view`. */
export function onQueueEdit(tx: Tx, view: ViewId, session: SessionId, key: PromptKey): void {
  const told = waiting(tx, session, key)
  if (!told || liveOf(tx, session)?.taking.some((each) => each.key === key)) return
  const prompt = told.left === undefined ? told.prompt : null
  const each: Taking = { key, view, prompt, asked: false, again: false }
  setLive(tx, session, (live) => ({ taking: [...live.taking, each] }))
  if (prompt) takeOut(tx, session, key)
  else read(tx, session, key)
}

function drop(tx: Tx, session: SessionId, key: PromptKey): Taking | null {
  const found = liveOf(tx, session)?.taking.find((each) => each.key === key) ?? null
  setLive(tx, session, (live) => ({ taking: live.taking.filter((each) => each !== found) }))
  return found
}

/** localixd's word on a prompt taken out to edit: its words come back only when it was. */
export function onTaken(tx: Tx, session: SessionId, key: PromptKey, result: unknown): void {
  const each = drop(tx, session, key)
  const answer = obj(result)
  const mine = each?.again === true && str(answer, 'state') === 'removed'
  if (!each?.prompt || (bool(answer, 'removed') !== true && !mine)) return
  const back = draftOf(each.prompt.flatMap((block) => partOf(block) ?? []))
  if (back)
    post(tx, each.view, { type: 'insert', parts: back, into: session, back: { said: null } })
}

export function onTakeFailed(tx: Tx, session: SessionId, key: PromptKey, error: CallError): void {
  drop(tx, session, key)
  refused(tx, 'The message was not taken back', session, error)
}

/** The chat is open on a new connection: what was being taken out, read or merged is asked again. */
export function retake(tx: Tx, session: SessionId): void {
  setLive(tx, session, (live) => ({
    // One read, or still waiting; one that left before it was read was never this client's.
    taking: live.taking.flatMap((each) =>
      each.prompt || waiting(tx, session, each.key)
        ? [{ ...each, again: each.again || each.asked }]
        : [],
    ),
  }))
  for (const { key, prompt } of liveOf(tx, session)?.taking ?? [])
    (prompt ? takeOut : read)(tx, session, key)
  merge(tx, session)
}

/** What the person typed in the block; null for any other block. */
const typed = (block: Block) => (block['type'] === 'text' ? (str(block, 'text') ?? '') : null)

/** One text of the prompts' own, with a blank line between, then every other block once. */
function merged(prompts: readonly (readonly Block[])[]): readonly Block[] {
  const texts = prompts.map((blocks) =>
    blocks
      .flatMap((block) => typed(block) ?? [])
      .join('')
      .trim(),
  )
  const words = texts.filter((text) => text !== '')
  const seen = new Set<string>()
  const rest = prompts.flat().filter((block) => {
    const id = JSON.stringify(block)
    if (typed(block) !== null || seen.has(id)) return false
    seen.add(id)
    return true
  })
  return words.length === 0 ? rest : [{ type: 'text', text: words.join('\n\n') }, ...rest]
}

/** Puts the queue as one prompt once every one of it is read whole. */
function mergeWhole(tx: Tx, session: SessionId): void {
  const merging = liveOf(tx, session)?.merging
  const whole = merging?.keys.flatMap((key) => {
    const blocks = merging.whole[key]
    return blocks ? [blocks] : []
  })
  if (!merging || !whole || whole.length < merging.keys.length) return
  if (!isOpen(tx, session)) return reopen(tx, session)
  const { key, keys } = merging
  const prompt = [...merged(whole)] as QueuePutParams['prompt']
  const params = { sessionId: session, key, prompt, instead: [...keys] }
  call(tx, '_ai.localix/queue/put', params, { kind: 'merge', session })
}

/** Reads what is not here whole yet of the queue being merged, and puts it once all is. */
function merge(tx: Tx, session: SessionId): void {
  const merging = liveOf(tx, session)?.merging
  if (!merging) return
  for (const key of merging.keys) if (!(key in merging.whole)) read(tx, session, key)
  mergeWhole(tx, session)
}

/**
 * Every waiting prompt as one, under `key`, in the first's place. One that may have been sent
 * already is not merged: it is the person's to decide on by itself.
 */
export function onQueueMerge(tx: Tx, session: SessionId, key: PromptKey): void {
  if (liveOf(tx, session)?.merging) return
  const prompts = liveOf(tx, session)?.queue.prompts ?? []
  const waits = prompts.filter((told) => CAN[told.state]?.merge)
  if (waits.length < 2 || prompts.some((told) => CAN[told.state]?.merge === false)) return
  const known = waits.flatMap((told) => {
    const each = promptKey(told.key)
    return each === null ? [] : [{ key: each, told }]
  })
  const here = known.filter(({ told }) => told.left === undefined)
  const whole = Object.fromEntries(here.map((each) => [each.key, each.told.prompt]))
  const keys = known.map((each) => each.key)
  setLive(tx, session, () => ({ merging: { key, keys, whole } }))
  merge(tx, session)
}

/** A queued prompt read whole, for whatever asked for it; gone meanwhile, nothing is done. */
export function onWholePrompt(tx: Tx, session: SessionId, key: PromptKey, result: unknown): void {
  const answer = obj(result)
  const live = liveOf(tx, session)
  if (!live) return
  const prompt = answer && 'prompt' in answer ? list(answer, 'prompt') : null
  if (live.taking.some((each) => each.key === key && each.prompt === null)) {
    if (prompt === null) drop(tx, session, key)
    else {
      const taking = live.taking.map((each) => (each.key === key ? { ...each, prompt } : each))
      setLive(tx, session, () => ({ taking }))
      takeOut(tx, session, key)
    }
  }
  const { merging } = live
  if (!merging?.keys.includes(key)) return
  if (prompt === null) return setLive(tx, session, () => ({ merging: null }))
  const whole = { ...merging.whole, [key]: prompt }
  setLive(tx, session, () => ({ merging: { ...merging, whole } }))
  mergeWhole(tx, session)
}

export function onWholeFailed(tx: Tx, session: SessionId, key: PromptKey, error: CallError): void {
  drop(tx, session, key)
  setLive(tx, session, () => ({ merging: null }))
  refused(tx, 'The message could not be read', session, error)
}

/** localixd took the merged prompt; its place is told as the queue's change. */
export const onMerged = (tx: Tx, session: SessionId): void =>
  setLive(tx, session, () => ({ merging: null }))

/** The queue changed while it was merged: it stands as it is, and the person may merge it again. */
export function onMergeFailed(tx: Tx, session: SessionId, error: CallError): void {
  onMerged(tx, session)
  log(tx, 'info', `the queue was not merged: ${error.message} [${error.code}]`)
  const why = str(obj(error.data), 'reason') ?? describe(error)
  errorNotice(tx, session, `The messages were not merged: ${why}`, error.code)
}
