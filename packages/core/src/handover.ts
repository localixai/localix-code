/**
 * A prompt that hands another chat to the agent: a `context` part of source `session`, its `ref`
 * the chat's id, comes from the host with no text. The core fills it with that chat's transcript
 * as text: at once from its own state when the chat is open here, else by resuming it apart for
 * its newest turns (`handover-answer.ts` reads the replay), the prompt held meanwhile. A read
 * declares no server this client serves (`readServers`): the chat's tools stay with their client.
 */
import type { ReplayFrom } from '@localix-ai/localixd-sdk'
import type { ContextSource, PromptPart, SessionId } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'

import type { Hole, Peek } from './state.ts'
import { transcriptText } from './transcript-text.ts'
import type { Tx } from './tx.ts'
import { call, readServers } from './tx.ts'

/** Turns of a closed chat read for it. */
const TURNS = 10

/** Sources whose text the core reads itself, by the part's `ref`. */
const READ_BY_CORE: { readonly [K in ContextSource]: boolean } = {
  problems: false,
  terminal: false,
  changes: false,
  commit: false,
  branch: false,
  session: true,
  issue: false,
  pull: false,
  page: false,
  element: false,
  card: false,
}

/** The chat a part hands over and still has to be read, or null for any other part. */
function chatOf(part: PromptPart | undefined): SessionId | null {
  if (!part || !('source' in part) || !READ_BY_CORE[part.source] || part.text !== '') return null
  return part.ref === null ? null : sessionId(part.ref)
}

/** Text the core puts in a part when the chat had nothing to show. */
export const EMPTY_CHAT = '(This chat has no messages yet.)'

/** What a part says when its chat could not be read, and why. */
export const unread = (label: string, reason: string) =>
  `(The chat “${label}” could not be read: ${reason}.)`

/**
 * The part as it goes now: an open chat's transcript, or why an unlisted one cannot be read; null
 * when its chat must first be resumed apart and read.
 */
export function filledNow(tx: Tx, part: PromptPart): PromptPart | null {
  const chat = chatOf(part)
  if (chat === null || !('source' in part)) return part
  const view = tx.state.view.open[chat]
  if (view) return { ...part, text: transcriptText(view.items) || EMPTY_CHAT }
  const listed = tx.state.view.sessions.some((entry) => entry.id === chat)
  return listed ? null : { ...part, text: unread(part.label, 'it is not in the session list') }
}

/**
 * Read the chat a part hands over: it joins a read already under way, or the chat is resumed apart
 * with its newest turns replayed, into no view (`handover-answer.ts`).
 */
export function askChat(tx: Tx, hole: Hole, part: PromptPart): void {
  const chat = chatOf(part)
  if (chat === null) return
  const peek = tx.state.peeks[chat]
  const holes = [...(peek?.holes ?? []), hole]
  const next: Peek = peek
    ? { ...peek, holes }
    : { holes, updates: [], replayed: false, answered: false, busy: false }
  tx.state = { ...tx.state, peeks: { ...tx.state.peeks, [chat]: next } }
  if (peek) return
  const cwd = tx.state.view.sessions.find((entry) => entry.id === chat)?.cwd ?? ''
  const replayFrom: ReplayFrom = { type: '_ai.localix/tail', turns: TURNS }
  const params = { sessionId: chat, cwd, mcpServers: readServers(tx), replayFrom }
  call(tx, 'session/resume', params, { kind: 'peek', chat })
}
