/**
 * What was said: the person's messages (a prompt's echo confirms the item shown when it was
 * sent, matched by its idempotency key), the agent's answer and thoughts as they stream, and a
 * compaction's summary; what the person said that an agent gives back as text is read for the
 * chips it was sent as (`revive.ts`). A chunk appends (`item.append`); a whole message or a change of state
 * puts the item (`item.put`).
 */
import type { Item, ItemId, PromptPart, SessionId, StreamingKind } from '@localix-code/contracts'
import { itemId, promptKey } from '@localix-code/contracts'

import { markdownOf, markdownOfAll, mergeParts, partOf } from './content.ts'
import { movedOn } from './fold-turn.ts'
import { revive } from './revive.ts'
import type { Ctx, Folds } from './fold-types.ts'
import type { Tx } from './tx.ts'
import { emit, findItem, liveOf, own, put, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { metaOf, str } from './wire.ts'

function idOf(update: Obj, key: string, prefix = ''): ItemId | null {
  const raw = str(update, key)
  return raw === null ? null : itemId(`${prefix}${raw}`)
}

type StreamingItem = Extract<Item, { kind: StreamingKind }>

const NEW_ITEM: {
  readonly [K in StreamingKind]: (
    id: ItemId,
    markdown: string,
    ctx: Pick<Ctx, 'at' | 'subagent'>,
  ) => Extract<Item, { kind: K }>
} = {
  text: (id, markdown, { subagent }) => ({ kind: 'text', id, markdown, streaming: true, subagent }),
  thought: (id, markdown, { at, subagent }) => ({
    kind: 'thought',
    id,
    markdown,
    streaming: true,
    startedAt: at,
    endedAt: null,
    subagent,
  }),
  compaction: (id, markdown, { subagent }) => ({
    kind: 'compaction',
    id,
    markdown,
    streaming: true,
    subagent,
  }),
}

/** A new streaming item of the kind, typed as the streaming items' union. */
function begin(kind: StreamingKind, id: ItemId, markdown: string, ctx: Ctx) {
  const make = NEW_ITEM[kind] as (id: ItemId, markdown: string, ctx: Ctx) => StreamingItem
  return make(id, markdown, ctx)
}

/**
 * The id of what the agent or a subagent says, scoped by kind and subagent so a wire `messageId`
 * reused across a thought and an answer never merges the two into one item.
 */
function saidId(update: Obj, ctx: Ctx, kind: 'text' | 'thought'): ItemId | null {
  const owner = ctx.subagent === null ? '' : `${ctx.subagent}/`
  const scope = kind === 'thought' ? 'thought:' : ''
  return idOf(update, 'messageId', `${owner}${scope}`)
}

/** A chunk of streaming text: appended to its item, or the item begun with it. */
interface Piece {
  readonly kind: StreamingKind
  readonly id: ItemId
  readonly text: string
}

function stream(tx: Tx, ctx: Ctx, { kind, id, text }: Piece): void {
  const prior = findItem(tx, ctx.session, id)
  if (prior && prior.kind === kind) {
    if (text.length > 0 && 'streaming' in prior && prior.streaming)
      emit(tx, { op: 'item.append', session: ctx.session, id, text, terminal: null })
    return
  }
  put(tx, ctx.session, begin(kind, id, text, ctx))
}

/** A whole message: its item put with all its text, done streaming. One with no content only
 *  announces the message (a harness's replay says it so, its text in the chunks after): it
 *  begins the item as a stream, or leaves one already begun as it is. */
function whole(tx: Tx, ctx: Ctx, { kind, id, text: markdown }: Piece, empty = false): void {
  if (empty) return stream(tx, ctx, { kind, id, text: '' })
  const begun = begin(kind, id, markdown, ctx)
  const prior = findItem(tx, ctx.session, id)
  const startedAt = prior && prior.kind === kind && 'startedAt' in prior ? prior.startedAt : ctx.at
  const done: Item =
    'startedAt' in begun
      ? { ...begun, streaming: false, startedAt, endedAt: ctx.at }
      : { ...begun, streaming: false }
  put(tx, ctx.session, done)
}

function confirmEcho(tx: Tx, ctx: Ctx, messageId: string, target: ItemId): void {
  const { session, at } = ctx
  const item = findItem(tx, session, target)
  const raw: string = target
  setLive(tx, session, (live) => ({
    echoes: { ...live.echoes, [messageId]: target },
    sent: live.sent.filter((key) => key !== raw),
  }))
  if (item && 'echo' in item) put(tx, session, { ...item, echo: 'confirmed', at: at ?? item.at })
}

/** The optimistic item this echo confirms, by its key or its message id; null for none. */
function echoTarget(tx: Tx, session: SessionId, update: Obj, messageId: string): ItemId | null {
  const live = liveOf(tx, session)
  const known = live?.echoes[messageId]
  if (known) return known
  // A `user_message` or `user_message_chunk`: the SDK reads the key the same on either.
  const key = promptKey(metaOf('UserMessage', update, 'ai.localix/prompt')?.idempotencyKey ?? '')
  return key && live?.sent.includes(key) ? own(itemId, key) : null
}

const contentList = (update: Obj): readonly unknown[] => {
  const content = update['content']
  return Array.isArray(content) ? content : []
}

function user(tx: Tx, ctx: Ctx, update: Obj, chunk: boolean): void {
  const blocks = chunk ? [update['content']] : contentList(update)
  const messageId = str(update, 'messageId')
  const id = idOf(update, 'messageId')
  if (messageId === null || !id) return
  const target = echoTarget(tx, ctx.session, update, messageId)
  if (target) return confirmEcho(tx, ctx, messageId, target)
  const parts = blocks.flatMap((block) => partOf(block) ?? [])
  const prior = findItem(tx, ctx.session, id)
  // The message as said so far, before its text is read for chips: a chip's link may come in
  // one chunk and its embedded text in a later one (`revive.ts`).
  const said = liveOf(tx, ctx.session)?.said
  const shown: readonly PromptPart[] = prior && 'parts' in prior ? prior.parts : []
  const before: readonly PromptPart[] = !chunk ? [] : said?.id === id ? said.parts : shown
  const merged = parts.reduce<PromptPart[]>((all, part) => mergeParts(all, part), [...before])
  setLive(tx, ctx.session, () => ({ said: { id, parts: merged } }))
  const at = prior && 'at' in prior ? prior.at : ctx.at
  put(tx, ctx.session, {
    kind: 'user',
    id,
    parts: revive(merged),
    at,
    echo: 'confirmed',
    subagent: ctx.subagent,
  })
}

/** A whole answer or thought, or the announcement of one (`whole`). */
function wholeSaid(tx: Tx, ctx: Ctx, update: Obj, kind: 'text' | 'thought'): void {
  const id = saidId(update, ctx, kind)
  movedOn(tx, ctx, id)
  const blocks = contentList(update)
  if (id) whole(tx, ctx, { kind, id, text: markdownOfAll(blocks) }, blocks.length === 0)
}

export const FOLD_TEXT: Folds<
  | 'user_message_chunk'
  | 'user_message'
  | 'agent_message_chunk'
  | 'agent_message'
  | 'agent_thought_chunk'
  | 'agent_thought'
  | 'compaction_update'
  | 'compaction_summary_chunk'
> = {
  user_message_chunk: (tx, ctx, update) => user(tx, ctx, update, true),
  user_message: (tx, ctx, update) => user(tx, ctx, update, false),
  agent_message_chunk: (tx, ctx, update) => {
    const id = saidId(update, ctx, 'text')
    movedOn(tx, ctx, id)
    if (id) stream(tx, ctx, { kind: 'text', id, text: markdownOf(update['content']) })
  },
  agent_message: (tx, ctx, update) => {
    wholeSaid(tx, ctx, update, 'text')
  },
  agent_thought_chunk: (tx, ctx, update) => {
    const id = saidId(update, ctx, 'thought')
    movedOn(tx, ctx, id)
    if (id) stream(tx, ctx, { kind: 'thought', id, text: markdownOf(update['content']) })
  },
  agent_thought: (tx, ctx, update) => {
    wholeSaid(tx, ctx, update, 'thought')
  },
  compaction_update: (tx, ctx, update) => {
    const id = idOf(update, 'compactionId', 'compaction:')
    if (!id) return
    const status = str(update, 'status') ?? 'in_progress'
    const summary = Array.isArray(update['summary']) ? markdownOfAll(update['summary']) : null
    const error = str(update, 'error')
    const prior = findItem(tx, ctx.session, id)
    const markdown = error ?? summary ?? (prior && 'markdown' in prior ? prior.markdown : '')
    const streaming = ['in_progress'].includes(status)
    put(tx, ctx.session, { kind: 'compaction', id, markdown, streaming, subagent: ctx.subagent })
  },
  compaction_summary_chunk: (tx, ctx, update) => {
    const id = idOf(update, 'compactionId', 'compaction:')
    if (id) stream(tx, ctx, { kind: 'compaction', id, text: markdownOf(update['content']) })
  },
}
