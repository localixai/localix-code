/**
 * A call speaks in the window that received the answer. Its player outlives that window's composer on a handoff:
 * the other window can silence the very same answer, and listens for a message only once the player has finished.
 */
import type { Item, SessionId, VoiceView } from '@localix-code/contracts'
import { useEffect, useRef } from 'react'

import { listenTo } from '../composer/signals.ts'
import type { UiHost } from '../host.tsx'
import { useHost } from '../host.tsx'
import { preferences } from '../lib/preferences.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { useSlots } from '../slots.tsx'
import { answerIn, lastAsked } from '../spot/spot-face.ts'
import { aloud, languageOf, opening } from './aloud-words.ts'
import type { Call } from './call.ts'
import { callNow, passOver, quiet, speaking } from './call.ts'
import { openPlayer } from './player.ts'
import { useVoice } from './voice-context.tsx'
import type { Fell } from './voice-ends.ts'
import { sayEnd } from './voice-ends.ts'

/** Whether the computer can speak now. */
export const canSpeak = (view: VoiceView | null | undefined): boolean =>
  view?.speech?.state.at === 'ready'

/** What is said, by whom it is heard, and who is told where it could not be. */
interface Saying {
  readonly host: UiHost
  /** The answer it is the beginning of. */
  readonly of: string
  readonly text: string
  readonly languages: readonly string[]
  readonly falls: (why: Fell) => void
}

/** The last samples can come after the person has gone to the other window. */
function say({ host, of, text, languages, falls }: Saying): void {
  const id = newPromptKey()
  const player = openPlayer((isHeard) => {
    if (isHeard) release()
    else falls('unsaid')
    quiet(id)
  })
  const unlisten = listenTo(host, {
    voice: (signal) => {
      if (signal.id !== id) return
      const { said } = signal
      if (said.at === 'spoke') player.piece(said.data)
      else if (said.at === 'spoken') {
        if (said.failed) falls('unsaid')
        player.last()
      }
    },
  })
  const stop = speaking(id, of, () => {
    release()
    player.stop()
    host.post({ type: 'voice.hush', id })
  })
  // If that window actually closes, the new one must not wait for samples that will never come.
  const leaving = () => quiet(id)
  globalThis.addEventListener('pagehide', leaving)
  function release(): void {
    globalThis.removeEventListener('pagehide', leaving)
    unlisten()
    stop()
  }
  host.post({
    type: 'voice.say',
    id,
    text,
    speaker: preferences().answersBy,
    language: languageOf(text, languages),
  })
}

/** Whether something was asked after that answer: it is of no use any more. */
const isPast = (items: readonly Item[], last: string | null | undefined): boolean => {
  const at = items.findIndex((item) => 'id' in item && item.id === last)
  return at !== -1 && lastAsked(items) > at
}

/** The answer whose opening is whole by now and is to be said on a call of that session; null, there is none. While an agent
 *  writes, the composer is not drawn for each word, but for this it is (`dock/dock.tsx`). */
export function opensAloud(session: SessionId, items: readonly Item[]): string | null {
  const call = callNow()
  if (call === null || call.session !== session || call.held || call.silent === true) return null
  const answer = answerIn(items)
  return answer === null || answer.id === call.last || opening(answer.markdown) === ''
    ? null
    : answer.id
}

/** So much of each end of an answer is enough to know it by, with how long it is. */
const ENDS = 200

/** What an answer is known again by, whatever it is called: a window that opens the chat anew may have its agent tell it all once more. */
const shortOf = (markdown: string): string => {
  const said = markdown.replace(/\s+/gu, '')
  return `${said.length} ${said.slice(0, ENDS)} ${said.slice(-ENDS)}`
}

/** The last answer is whole, and was said or passed over: it is known by what it says from now on. */
function keepsLast(items: readonly Item[]): boolean {
  const answer = answerIn(items)
  if (answer === null || answer.id !== callNow()?.last) return false
  passOver(answer.id, shortOf(answer.markdown))
  return true
}

/** What is to be done of the last answer now. */
type Due =
  | { readonly does: 'waits' }
  /** It is not to be said, now or later. */
  | { readonly does: 'passes'; readonly last: string | null }
  | { readonly does: 'says'; readonly of: string; readonly text: string }

interface Now {
  readonly items: readonly Item[]
  readonly known: boolean
  readonly busy: boolean
  /** The agent was seen at work here since the last of its answers. */
  readonly hasWorked: boolean
  readonly isUnwanted: boolean
  readonly isAble: boolean
}

function dueOf(call: Call, now: Now): Due {
  const { items, known, busy, hasWorked, isUnwanted } = now
  const answer = answerIn(items)
  const last = answer?.id ?? null
  // What stood there before the call was read.
  if (!known) return { does: 'waits' }
  if (call.last === undefined) return { does: 'passes', last: busy ? null : last }
  if (answer === null || last === call.last) return { does: 'waits' }
  const isOld = !hasWorked && shortOf(answer.markdown) === call.lastSays
  return isOld || isUnwanted ? { does: 'passes', last } : newOf(call, answer, now)
}

/** An answer nobody has heard yet: its opening while the rest is written, or all of a short one. */
function newOf(
  call: Call,
  { id, markdown }: { readonly id: string; readonly markdown: string },
  { busy, isAble }: Now,
): Due {
  const text = busy ? opening(markdown) : aloud(markdown)
  if (!isAble || text === '') return busy ? { does: 'waits' } : { does: 'passes', last: id }
  // One at a time: the next is said as this one was heard.
  return call.speech ? { does: 'waits' } : { does: 'says', of: id, text }
}

/** Says the beginning of each answer of a call's session: as soon as it is written, while the agent writes the rest, and what is
 *  short as it is whole. */
export function useAnswersAloud(at: {
  readonly call: Call | null
  readonly items: readonly Item[]
  /** What was said in it has come: until then nobody knows what stood there before the call. */
  readonly known: boolean
  readonly busy: boolean
  readonly taken: boolean
  /** The turn that ended was stopped: what there is of its answer is not what the person wants to hear. */
  readonly halted: boolean
}): { readonly speaks: boolean; readonly hush: () => void } {
  const { call, items, known, busy, taken, halted } = at
  const host = useHost()
  const view = useVoice()?.view
  const falls = useSlots().small?.fell ?? sayEnd
  const id = call?.speech
  const hush = () => {
    if (id) quiet(id)
  }
  const worked = useRef(busy)
  useEffect(() => {
    if (busy) worked.current = true
  }, [busy])
  useEffect(() => {
    if (!call || callNow() !== call) return
    const isUnwanted = taken || call.held || call.silent === true || (halted && !busy)
    if (isUnwanted || isPast(items, call.last)) hush()
    const hasWorked = worked.current
    const due = dueOf(call, { items, known, busy, hasWorked, isUnwanted, isAble: canSpeak(view) })
    if (due.does === 'passes') passOver(due.last)
    else if (due.does === 'says')
      say({ host, of: due.of, text: due.text, languages: view?.languages ?? [], falls })
    if (!busy && keepsLast(items)) worked.current = false
  })
  return { speaks: Boolean(id), hush }
}
