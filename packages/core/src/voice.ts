/**
 * Speaking a message (TERM-201), as localixd does it: the languages it hears, read once it is ready
 * and followed; and each voice a page begins, under the page's own id. The page speaks at once: what
 * it sends before localixd has named the voice waits here, in order, and goes with it. A voice ends
 * once for its page, whichever comes first: its final words, the daemon's word that it ended, a
 * refusal, or the connection's end. A connection has one voice: the next one waits here until localixd
 * is done with the one before it, and what is said meanwhile waits with it.
 */
import type { VoiceEnd, VoiceIntent, VoiceSaid, VoiceView, ViewId } from '@localix-code/contracts'
import { VOICE_ENDS, VOICE_FAULTS } from '@localix-code/contracts'

import type { Answers } from './answers.ts'
import { refused } from './errors.ts'
import type { CallError } from './link.ts'
import { without } from './state.ts'
import { hush, hushAll, hushPage, say, SAY_ANSWERS } from './saying.ts'
import { bring, bringsLost, brought, notBrought, SPEECH, told } from './voice-brings.ts'
import type { VoiceRun, VoiceTag } from './voice-types.ts'
import type { Tx } from './tx.ts'
import { call, log, post, tell } from './tx.ts'
import type { Obj } from './wire.ts'
import { bool, list, num, obj, str, strings } from './wire.ts'

/** Sound held before localixd answers: half a minute at the page's 64 ms a piece. */
const HELD = 470

/** How a download stands; one a newer localixd says another way is not here. */
function standOf(value: unknown): VoiceView['engine'] {
  const said = obj(value)
  const at = str(said, 'at')
  const why = str(said, 'why')
  const read: Readonly<Record<string, VoiceView['engine']>> = {
    coming: { at: 'coming', got: num(said, 'got') ?? 0, size: num(said, 'size') ?? 1 },
    ready: { at: 'ready' },
    failed: { at: 'failed', why: VOICE_FAULTS.find((fault) => fault === why) ?? 'broken' },
  }
  return read[at ?? ''] ?? { at: 'absent' }
}

function modelOf(said: Obj | null): VoiceView['hears'] {
  const [name, maker] = [str(said, 'name'), str(said, 'maker')]
  const [license, page] = [str(said, 'license'), str(said, 'page')]
  // The page becomes a link: an address of the web, or nothing.
  if (name === null || maker === null || license === null || !page?.startsWith('https://'))
    return null
  return { name, maker, license, page }
}

const speechOf = (said: Obj | null): VoiceView['speech'] =>
  said === null
    ? null
    : {
        size: num(said, 'size') ?? 0,
        state: standOf(said['state']),
        languages: strings(said, 'languages'),
        model: modelOf(obj(said['model'])),
      }

/** The whole of what localixd says of voice. */
function voiceOf(body: Obj | null): VoiceView | null {
  if (body === null || !Array.isArray(body['packs'])) return null
  return {
    engine: standOf(body['engine']),
    packs: list(body, 'packs').flatMap((pack) => {
      const id = str(pack, 'id')
      const languages = list(pack, 'languages').flatMap((each) => {
        const [code, name] = [str(each, 'code'), str(each, 'name')]
        return code === null || name === null ? [] : [{ code, name }]
      })
      const size = num(pack, 'size') ?? 0
      return id === null ? [] : [{ id, languages, size, state: standOf(pack['state']) }]
    }),
    languages: strings(body, 'languages'),
    microphone: bool(body, 'microphone') === true,
    speech: speechOf(obj(body['speech'])),
    hears: modelOf(obj(body['hears'])),
  }
}

export const onVoices = (tx: Tx, payload: unknown): void => told(tx, voiceOf(obj(payload)))

export const askVoices = (tx: Tx): void =>
  call(tx, '_ai.localix/voice/read', {}, { kind: 'voices' })

function put(tx: Tx, id: string, change: Partial<VoiceRun>): void {
  const run = tx.state.voices[id]
  if (run === undefined) return
  tx.state = { ...tx.state, voices: { ...tx.state.voices, [id]: { ...run, ...change } } }
}

/** Its last word to the page, unless that let it go, and it is forgotten. */
function forget(tx: Tx, id: string, said: VoiceSaid): void {
  const run = tx.state.voices[id]
  if (run === undefined) return
  tx.state = { ...tx.state, voices: without(tx.state.voices, id) }
  if (!run.left) post(tx, run.page, { type: 'voice', id, said })
}

/** The connection is gone, and every voice on it. */
export function voicesLost(tx: Tx): void {
  hushAll(tx)
  bringsLost(tx)
  for (const id of Object.keys(tx.state.voices)) forget(tx, id, { at: 'ended', why: 'offline' })
}

/** Asks localixd for the voice that waits, if there is one and nothing is before it any more. */
function goOn(tx: Tx): void {
  const all = Object.entries(tx.state.voices)
  if (all.some(([, run]) => run.waits === null)) return
  const [id, run] = all[0] ?? []
  if (id === undefined || !run?.waits) return
  const { source, phrases } = run.waits
  put(tx, id, { waits: null })
  const likely = phrases.filter((phrase) => phrase !== '' && phrase.length <= 64).slice(0, 64)
  call(tx, '_ai.localix/voice/start', { source, phrases: likely }, { kind: 'voiceStart', id })
}

/** It is over, and the next one begins. */
function end(tx: Tx, id: string, said: VoiceSaid): void {
  forget(tx, id, said)
  goOn(tx)
}

const askEnd = (tx: Tx, id: string, voice: string): void =>
  call(tx, '_ai.localix/voice/finish', { voice }, { kind: 'voiceFinish', id })

const drop = (tx: Tx, voice: string): void =>
  call(tx, '_ai.localix/voice/cancel', { voice }, { kind: 'voiceCancel' })

/** Its page wants no more of it. One localixd is just naming can be cancelled only by that name, and stands until then. */
function letGo(tx: Tx, id: string): void {
  const run = tx.state.voices[id]
  if (run === undefined) return
  if (run.voice === null && run.waits === null) return put(tx, id, { left: true })
  tx.state = { ...tx.state, voices: without(tx.state.voices, id) }
  if (run.voice !== null) drop(tx, run.voice)
}

/** A page that is gone speaks no more. */
export function voicesLeft(tx: Tx, page: ViewId): void {
  hushPage(tx, page)
  for (const [id, run] of Object.entries(tx.state.voices)) if (run.page === page) letGo(tx, id)
  goOn(tx)
}

/** A person speaks to one place at a time: a voice still heard ends as another begins, and its page keeps its words. */
function endsOthers(tx: Tx): void {
  for (const [id, run] of Object.entries(tx.state.voices)) {
    if (run.finishing || run.left) continue
    post(tx, run.page, { type: 'voice', id, said: { at: 'ended', why: 'broken' } })
    letGo(tx, id)
  }
}

/** A change to what is here: a refusal is told in these words. */
const changes = (words: string): VoiceTag => ({ kind: 'voiceChange', refused: words })

type Acts = {
  readonly [T in VoiceIntent['type']]: (
    tx: Tx,
    page: ViewId,
    intent: Extract<VoiceIntent, { type: T }>,
  ) => void
}

const ACTS: Acts = {
  'voice.add': (tx, _page, asked) => bring(tx, asked),
  'voice.remove': (tx, _page, { pack }) =>
    call(tx, '_ai.localix/voice/remove', { pack }, changes('The language could not be removed')),
  'voice.languages': (tx, _page, { languages: [first, ...rest] }) => {
    if (first === undefined) return
    const languages: [string, ...string[]] = [first, ...rest]
    const tag = changes('The languages could not be changed')
    call(tx, '_ai.localix/voice/languages', { languages }, tag)
  },
  'voice.start': (tx, page, start) => {
    endsOthers(tx)
    const run: VoiceRun = {
      page,
      voice: null,
      held: [],
      finishing: false,
      waits: start,
      left: false,
    }
    tx.state = { ...tx.state, voices: { ...tx.state.voices, [start.id]: run } }
    if (!tx.state.conn.greeted) return forget(tx, start.id, { at: 'ended', why: 'offline' })
    goOn(tx)
  },
  'voice.audio': (tx, _page, { id, data }) => {
    const run = tx.state.voices[id]
    if (run === undefined) return
    if (run.voice !== null) return tell(tx, '_ai.localix/voice/audio', { voice: run.voice, data })
    if (run.held.length < HELD) put(tx, id, { held: [...run.held, data] })
  },
  'voice.finish': (tx, _page, { id }) => {
    const voice = tx.state.voices[id]?.voice
    put(tx, id, { finishing: true })
    if (typeof voice === 'string') askEnd(tx, id, voice)
  },
  'voice.cancel': (tx, _page, { id }) => {
    letGo(tx, id)
    goOn(tx)
  },
  'voice.speech': (tx, _page, { on }) => {
    if (on) return bring(tx, null)
    brought(tx, SPEECH)
    call(tx, '_ai.localix/voice/speech', { on }, changes('The voice could not be removed'))
  },
  'voice.say': say,
  'voice.hush': (tx, _page, { id }) => hush(tx, id),
}

export function onVoiceIntent(tx: Tx, page: ViewId, intent: VoiceIntent): void {
  const act = ACTS[intent.type] as (tx: Tx, page: ViewId, intent: VoiceIntent) => void
  act(tx, page, intent)
}

/** localixd named the voice: what waited for the name goes, in the order it came. */
function onStarted(tx: Tx, id: string, result: unknown): void {
  const voice = str(obj(result), 'voice')
  if (voice === null) return end(tx, id, { at: 'ended', why: 'broken' })
  const run = tx.state.voices[id]
  if (run === undefined) return drop(tx, voice)
  put(tx, id, { voice, held: [] })
  if (run.left) {
    letGo(tx, id)
    return goOn(tx)
  }
  for (const data of run.held) tell(tx, '_ai.localix/voice/audio', { voice, data })
  if (run.finishing) askEnd(tx, id, voice)
}

function onFailed(tx: Tx, id: string, error: CallError): void {
  log(tx, 'warn', `a voice was refused: ${error.message}`)
  end(tx, id, { at: 'ended', why: 'broken' })
}

/** The page's id of the voice a notification names. */
function idOf(tx: Tx, params: Obj | null): string | null {
  const voice = str(params, 'voice')
  const found = Object.entries(tx.state.voices).find(([, run]) => run.voice === voice)
  return voice === null || found === undefined ? null : found[0]
}

export function onVoiceHeard(tx: Tx, payload: unknown): void {
  const params = obj(payload)
  const id = idOf(tx, params)
  const run = id === null ? undefined : tx.state.voices[id]
  if (id === null || run === undefined) return
  const said = {
    at: 'heard',
    settled: str(params, 'settled') ?? '',
    open: str(params, 'open') ?? '',
    level: num(params, 'level') ?? 0,
    done: num(params, 'done'),
  } as const
  post(tx, run.page, { type: 'voice', id, said })
}

export function onVoiceEnded(tx: Tx, payload: unknown): void {
  const params = obj(payload)
  const id = idOf(tx, params)
  const why: VoiceEnd = VOICE_ENDS.find((each) => each === str(params, 'why')) ?? 'broken'
  if (id !== null) end(tx, id, { at: 'ended', why })
}

export const VOICE_ANSWERS: Pick<Answers, VoiceTag['kind']> = {
  voices: {
    ok: (tx, _tag, result) => onVoices(tx, result),
    // One before voice has no such method: nothing of it shows.
    fail: (tx, _tag, error) => log(tx, 'info', `voice: ${error.message}`),
  },
  voiceBring: {
    ok: (tx, { what }, result) => {
      brought(tx, what)
      onVoices(tx, result)
    },
    fail: (tx, { what }, error) => notBrought(tx, what, error),
  },
  voiceChange: {
    ok: (tx, _tag, result) => onVoices(tx, result),
    fail: (tx, tag, error) => refused(tx, tag.refused, null, error),
  },
  voiceStart: {
    ok: (tx, { id }, result) => onStarted(tx, id, result),
    fail: (tx, { id }, error) => onFailed(tx, id, error),
  },
  voiceFinish: {
    ok: (tx, { id }, result) =>
      end(tx, id, { at: 'finished', text: str(obj(result), 'text') ?? '' }),
    fail: (tx, { id }, error) => onFailed(tx, id, error),
  },
  voiceCancel: { ok: () => undefined, fail: () => undefined },
  ...SAY_ANSWERS,
}
