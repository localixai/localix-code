/**
 * What the core keeps of a chat's queue beside the view: prompts localixd has not said it has, and
 * those being taken back or merged. The queue itself is localixd's (`queue.ts`).
 */
import type { Queue, QueuedPrompt } from '@localix-ai/localixd-sdk'
import type { PromptKey, PromptPart, SessionId, ViewId } from '@localix-code/contracts'

/** A content block as localixd carries it: an open object. */
export type Block = QueuedPrompt['prompt'][number]

/**
 * A prompt on its way to localixd: kept until it says it has it, so a dropped connection loses
 * none, and put again under its key, so none goes twice.
 */
export interface Outgoing {
  readonly key: PromptKey
  /** Its parts, those of a chat it hands over filled as they are read. */
  readonly parts: readonly PromptPart[]
  /** How many of those reads it waits for. */
  readonly reads: number
  /** The call went on this connection. */
  readonly asked: boolean
  /** It went on one, this or an earlier: localixd may have the prompt. */
  readonly tried: boolean
  /** Written over a queue that stands: it goes before what waits, and lets the queue go on. */
  readonly resume: boolean
  /** A Stop was said just before it, and its turn is not known to have ended: said again before it
   *  on the next connection, unless localixd has the prompt and so had the Stop. */
  readonly stop: boolean
  /** Why it is being taken back from localixd, which may have it: its chat was not opened. */
  readonly back: NotSent | null
  /** The page it was written in, which gets its words back when localixd does not take it; null
   *  for one no page wrote. */
  readonly view: ViewId | null
}

/** Why a prompt did not go: in words, and the refusal's code. */
export interface NotSent {
  readonly why: string
  readonly code: number
}

/** A queued prompt being taken back into the field of `view`. */
export interface Taking {
  readonly key: PromptKey
  readonly view: ViewId
  /** Its content blocks whole; null until they are read. */
  readonly prompt: readonly Block[] | null
  /** localixd was asked to take it out, on this connection. */
  readonly asked: boolean
  /** It was asked for on an earlier connection, whose answer did not come. */
  readonly again: boolean
}

/**
 * What a person asks of the queue: a prompt taken out or sent now, or the queue let go on. `stands`
 * is the queue's as the person saw it: an ask made again says it, so that it lets go of nothing that
 * came after it.
 */
export type QueueAsk = { readonly stands: number } & (
  | { readonly what: 'remove' | 'now'; readonly key: PromptKey }
  | { readonly what: 'resume' }
)

/** The queue read whole to be put as one prompt under `key`, kept until localixd answers the put. */
interface Merging {
  readonly key: PromptKey
  readonly keys: readonly PromptKey[]
  /** Each one's content blocks, as they come; the put goes once all did. */
  readonly whole: Readonly<Record<PromptKey, readonly Block[]>>
}

/** What the core keeps of an open chat's prompts, beside its view (`Live`). */
export interface QueueLive {
  /** Prompts shown as sent in the transcript and not yet echoed. */
  readonly sent: readonly PromptKey[]
  /** Those of them shown from a light copy: their echo brings what it left out. */
  readonly light: readonly PromptKey[]
  /** The newest prompts whose echo came. */
  readonly heard: readonly PromptKey[]
  /** Prompts on their way to localixd, which has not said it has them, in order (`outgoing.ts`). */
  readonly outgoing: readonly Outgoing[]
  /** The chat's queue as localixd last told it (`queue.ts`). */
  readonly queue: Queue
  /** Why the agent did not take the queue's first prompt, as it was said in the chat. */
  readonly refusal: string | null
  /** What was asked of it and not answered: asked again on the next connection
   *  (`queue-ask.ts`). */
  readonly asks: readonly QueueAsk[]
  /** Queued prompts being taken back to edit (`queue-edit.ts`). */
  readonly taking: readonly Taking[]
  /** The queue being read whole to be merged; null while none is. */
  readonly merging: Merging | null
}

/** A chat with nothing written in it. */
export const NO_QUEUE: QueueLive = {
  sent: [],
  light: [],
  heard: [],
  outgoing: [],
  queue: { prompts: [], stands: 0 },
  refusal: null,
  asks: [],
  taking: [],
  merging: null,
}

/** What a call on a chat's queue was for, by which its answer is read (`queue-answers.ts`). */
export type QueueTag =
  /** A prompt put in the chat's queue (`outgoing.ts`). */
  | { readonly kind: 'put'; readonly session: SessionId; readonly key: PromptKey }
  /** A prompt of a chat that was not opened, taken back from localixd (`outgoing.ts`). */
  | { readonly kind: 'back'; readonly session: SessionId; readonly key: PromptKey }
  /** A queued prompt taken out or sent now, or the queue let go on (`queue-ask.ts`). */
  | { readonly kind: 'queue'; readonly session: SessionId; readonly ask: QueueAsk }
  /** A queued prompt read whole, to edit it or to merge it (`queue-edit.ts`). */
  | { readonly kind: 'whole'; readonly session: SessionId; readonly key: PromptKey }
  /** A queued prompt taken out to be edited. */
  | { readonly kind: 'take'; readonly session: SessionId; readonly key: PromptKey }
  /** The queue put as one prompt. */
  | { readonly kind: 'merge'; readonly session: SessionId }
