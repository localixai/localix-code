/**
 * What was said: the person's messages (a prompt's echo confirms the item shown when it was
 * sent, matched by its idempotency key), the agent's answer and thoughts as they stream, and a
 * compaction's summary; what the person said that an agent gives back as text is read for the
 * chips it was sent as (`revive.ts`). A chunk appends (`item.append`); a whole message or a change of state
 * puts the item (`item.put`).
 */
import type {
  Item,
  ItemId,
  PromptKey,
  PromptPart,
  SessionId,
  StreamingKind,
} from '@localix-code/contracts'
import { itemId, promptKey } from '@localix-code/contracts'

import { markdownOf, markdownOfAll, mergeParts, partOf } from './content.ts'
import { movedOn } from './fold-turn.ts'
import { revive } from './revive.ts'
import type { Ctx, Folds } from './fold-types.ts'
import type { Live } from './state.ts'
import type { Tx } from './tx.ts'
import { emit, findItem, liveOf, own, put, setLive } from './tx.ts'
import type { Obj } from './wire.ts'
import { metaOf, str } from './wire.ts'

function idOf(update: Obj, key: string, prefix = ''): ItemId | null {
  const raw = str(update, key)
  return raw === null ? null : itemId(`${prefix}${raw}`)
}

type StreamingItem = Extract<Item, { kind: StreamingKind }>
type Said = Extract<Item, { kind: 'user' }>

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

/**
 * What a message goes on in once the agent moved on from it, to a tool call or a thought, and then
 * said more under the same `messageId`: a piece of its own after what came between, so that it is
 * read where it was said. It is named by what it follows, which every page of the history and the
 * live stream say alike.
 */
const furtherId = (id: ItemId, after: Item): ItemId =>
  own(itemId, `${furtherPrefix(id)}${after.id}`)
const furtherPrefix = (id: ItemId): string => `${id}#after:`
/** The message an item is a piece of, whichever page of the history named it. */
export const messageOf = (id: ItemId): string => id.replace(/#(?:after|before):.*$/s, '')
/** A name for the piece `id` of an older page, whose own is taken by a later piece. */
export const earlierId = (id: ItemId, taken: (id: ItemId) => boolean): ItemId => {
  for (let n = 1; ; n += 1) {
    const earlier = own(itemId, `${messageOf(id)}#before:${String(n)}`)
    if (!taken(earlier)) return earlier
  }
}
/** Tells a further piece of the message `id`. Its name is made once, for a new message is looked for in the whole of its chat. */
const furtherOf = (id: ItemId): ((item: Item) => boolean) => {
  const prefix = furtherPrefix(id)
  return (item) => item.id.startsWith(prefix)
}

/** The piece of the message `id` said last, and the speaker's own last item. */
function lastPiece(tx: Tx, { session, subagent }: Ctx, id: ItemId) {
  const items = tx.state.view.open[session]?.items ?? []
  const isFurther = furtherOf(id)
  const piece = items.findLast((item) => item.id === id || isFurther(item))
  return { piece, last: items.findLast((item) => item.subagent === subagent) }
}

function stream(tx: Tx, ctx: Ctx, { kind, id, text }: Piece): void {
  const { piece, last } = lastPiece(tx, ctx, id)
  if (!piece || piece.kind !== kind) return put(tx, ctx.session, begin(kind, id, text, ctx))
  if (text.length === 0) return
  if ('streaming' in piece && piece.streaming)
    return emit(tx, {
      op: 'item.append',
      session: ctx.session,
      id: piece.id,
      text,
      terminal: null,
    })
  // Said whole, or its turn over: a chunk of it now is one that was heard already.
  if (!last || last.id === piece.id || text.trim() === '') return
  put(tx, ctx.session, begin(kind, furtherId(id, last), text, ctx))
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
  setLive(tx, ctx.session, (live) => ({ wholes: { ...live.wholes, [id]: true } }))
  // It holds what its further pieces said.
  for (const item of (tx.state.view.open[ctx.session]?.items ?? []).filter(furtherOf(id)))
    emit(tx, { op: 'item.remove', session: ctx.session, id: item.id })
}

/** How many echoed prompts a chat remembers: more than its queue ever holds. */
const HEARD = 64

/** The key of the prompt a `user_message` or `user_message_chunk` reports: the SDK reads it the
 *  same on either. */
const keyOf = (update: Obj) =>
  promptKey(metaOf('UserMessage', update, 'ai.localix/prompt')?.idempotencyKey ?? '')

/** The optimistic item this echo confirms, by its key or its message id; null for none. */
function echoTarget(live: Live, key: PromptKey | null, messageId: string): ItemId | null {
  const known = live.echoes[messageId]
  if (known) return known
  return key && live.sent.includes(key) ? own(itemId, key) : null
}

const contentList = (update: Obj): readonly unknown[] => {
  const content = update['content']
  return Array.isArray(content) ? content : []
}

/** A message of the person's as it came: its parts, whole or one more chunk of them. */
interface Heard {
  readonly messageId: string
  readonly parts: readonly PromptPart[]
  readonly chunk: boolean
}

/** The message `id` as said so far, before its text is read for chips: a chip's link may come in
 *  one chunk and its embedded text in a later one (`revive.ts`). */
function soFar(tx: Tx, session: SessionId, id: ItemId, { parts, chunk }: Heard) {
  const prior = findItem(tx, session, id)
  const said = liveOf(tx, session)?.said
  const shown: readonly PromptPart[] = prior && 'parts' in prior ? prior.parts : []
  const before: readonly PromptPart[] = !chunk ? [] : said?.id === id ? said.parts : shown
  const merged = parts.reduce<PromptPart[]>((all, part) => mergeParts(all, part), [...before])
  setLive(tx, session, () => ({ said: { id, parts: merged } }))
  return revive(merged)
}

/**
 * The echo of a prompt shown as sent: confirmed. One shown from a light copy takes what the echo
 * says, chunk by chunk as it comes (`said` is such a one's alone, of those with an echo).
 */
function confirmEcho(tx: Tx, { session, at }: Ctx, item: Said, heard: Heard): void {
  const raw: string = item.id
  const live = liveOf(tx, session)
  const light = live?.light.some((key) => key === raw) === true && heard.parts.length > 0
  if (light) setLive(tx, session, () => ({ said: { id: item.id, parts: [] } }))
  const parts =
    light || live?.said?.id === item.id ? soFar(tx, session, item.id, heard) : item.parts
  setLive(tx, session, (now) => ({
    echoes: { ...now.echoes, [heard.messageId]: item.id },
    sent: now.sent.filter((key) => key !== raw),
    light: now.light.filter((key) => key !== raw || !light),
  }))
  put(tx, session, { ...item, parts, echo: 'confirmed', at: at ?? item.at })
}

function user(tx: Tx, ctx: Ctx, update: Obj, chunk: boolean): void {
  const { session } = ctx
  const blocks = chunk ? [update['content']] : contentList(update)
  const messageId = str(update, 'messageId')
  const id = idOf(update, 'messageId')
  const live = liveOf(tx, session)
  if (messageId === null || !id || !live) return
  const heard: Heard = { messageId, parts: blocks.flatMap((block) => partOf(block) ?? []), chunk }
  const key = keyOf(update)
  if (key) setLive(tx, session, () => ({ heard: [...live.heard, key].slice(-HEARD) }))
  const target = echoTarget(live, key, messageId)
  const shown = target && findItem(tx, session, target)
  if (shown && 'echo' in shown) return confirmEcho(tx, ctx, shown, heard)
  // A page took the place of the chat that showed it: it is shown as the page says it.
  if (target)
    setLive(tx, session, (now) => ({
      sent: now.sent.filter((each) => each !== key),
      light: now.light.filter((each) => each !== key),
    }))
  const prior = findItem(tx, session, id)
  put(tx, session, {
    kind: 'user',
    id,
    parts: soFar(tx, session, id, heard),
    at: prior && 'at' in prior ? prior.at : ctx.at,
    echo: 'confirmed',
    subagent: ctx.subagent,
  })
}

/** A chunk of an answer or a thought: the agent moved on from all but the piece it adds to. */
function chunkSaid(tx: Tx, ctx: Ctx, update: Obj, kind: 'text' | 'thought'): void {
  const id = saidId(update, ctx, kind)
  movedOn(tx, ctx, id && (lastPiece(tx, ctx, id).piece?.id ?? id))
  if (id) stream(tx, ctx, { kind, id, text: markdownOf(update['content']) })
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
  agent_message_chunk: (tx, ctx, update) => chunkSaid(tx, ctx, update, 'text'),
  agent_message: (tx, ctx, update) => {
    wholeSaid(tx, ctx, update, 'text')
  },
  agent_thought_chunk: (tx, ctx, update) => chunkSaid(tx, ctx, update, 'thought'),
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
