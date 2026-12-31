/**
 * What a page asked localixd to bring for voice, a pack of languages or the voice for answers, until localixd says itself how it
 * stands: on its way from the press on, or why it has not come, where that was refused, went with the connection, or was
 * forgotten by a localixd that began anew. So a page that waits for a language always hears how it ended.
 */
import type { VoiceIntent, VoiceMissing, VoiceStand, VoiceView } from '@localix-code/contracts'

import type { CallError } from './link.ts'
import { without } from './state.ts'
import type { Tx } from './tx.ts'
import { call, emit, log } from './tx.ts'

/** The voice for answers, which is no pack, among them. */
export const SPEECH = 'speech'

const STOPPED: VoiceStand = { at: 'failed', why: 'stopped' }

/** A right this device has not on that computer, or a person there who said no. */
const NOT_ALLOWED = -32_003

/** The view with one of them standing so. */
function stood(view: VoiceView, what: string, state: VoiceStand): VoiceView {
  if (what === SPEECH)
    return view.speech === null ? view : { ...view, speech: { ...view.speech, state } }
  const packs = view.packs.map((pack) => (pack.id === what ? { ...pack, state } : pack))
  return { ...view, packs }
}

function sizeOf(view: VoiceView, what: string): number {
  const size = what === SPEECH ? view.speech?.size : view.packs.find(({ id }) => id === what)?.size
  return size ?? 1
}

/** All there is to bring, with how it stands. */
const standing = (view: VoiceView | null): ReadonlyMap<string, VoiceStand['at']> =>
  new Map([
    ...(view?.packs ?? []).map(({ id, state }) => [id, state.at] as const),
    ...(view?.speech ? [[SPEECH, view.speech.state.at] as const] : []),
  ])

function stands(tx: Tx, what: string, state: VoiceStand): void {
  tx.state = { ...tx.state, brings: { ...tx.state.brings, [what]: state } }
  const { voice } = tx.state.view
  if (voice !== null) emit(tx, { op: 'voice', voice: stood(voice, what, state) })
}

/** What localixd says of voice, with what it has not heard of or refused laid over it. */
export function told(tx: Tx, voice: VoiceView | null): void {
  if (voice === null) return emit(tx, { op: 'voice', voice })
  const at = standing(voice)
  const open = Object.entries(tx.state.brings).filter(([what]) => at.get(what) === 'absent')
  tx.state = { ...tx.state, brings: Object.fromEntries(open) }
  emit(tx, {
    op: 'voice',
    voice: open.reduce((view, [what, state]) => stood(view, what, state), voice),
  })
}

/** Asks for one: a pack, and which of its languages are spoken then, or the voice for answers. */
export function bring(tx: Tx, asked: Extract<VoiceIntent, { type: 'voice.add' }> | null): void {
  const what = asked?.pack ?? SPEECH
  const { voice } = tx.state.view
  if (!tx.state.conn.greeted) return stands(tx, what, { at: 'failed', why: 'offline' })
  if (voice !== null) stands(tx, what, { at: 'coming', got: 0, size: sizeOf(voice, what) })
  if (asked === null)
    return call(tx, '_ai.localix/voice/speech', { on: true }, { kind: 'voiceBring', what })
  const [first, ...rest] = asked.languages
  if (first === undefined) return
  const languages: [string, ...string[]] = [first, ...rest]
  call(tx, '_ai.localix/voice/add', { pack: what, languages }, { kind: 'voiceBring', what })
}

/** localixd has heard of it: what it says is all there is. */
export function brought(tx: Tx, what: string): void {
  tx.state = { ...tx.state, brings: without(tx.state.brings, what) }
}

export function notBrought(tx: Tx, what: string, error: CallError): void {
  log(tx, 'warn', `voice: ${what} was refused: ${error.message} [${error.code}]`)
  const why: VoiceMissing = error.code === NOT_ALLOWED ? 'refused' : 'broken'
  stands(tx, what, { at: 'failed', why })
}

/** The connection is gone, and with it what localixd may never have heard. What was on its way goes on there, and is told as
 *  stopped only where the next one knows nothing of it. */
export function bringsLost(tx: Tx): void {
  for (const [what, at] of standing(tx.state.view.voice)) {
    const asked = tx.state.brings[what]
    if (asked?.at === 'coming') stands(tx, what, { at: 'failed', why: 'offline' })
    else if (asked === undefined && at === 'coming')
      tx.state = { ...tx.state, brings: { ...tx.state.brings, [what]: STOPPED } }
  }
}
