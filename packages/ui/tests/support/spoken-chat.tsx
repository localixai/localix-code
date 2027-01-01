/**
 * A composer, or the small window's, whose person is on a call with its agent: drawn as its agent works, rests and asks, with a
 * computer that tells what was heard. A test file opens it once.
 */
import { afterAll, afterEach, expect } from 'bun:test'
import { EditorView } from '@codemirror/view'
import type { Intent, SessionView, VoiceEnd, VoiceSaid, VoiceView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { ComposerField } from '../../src/composer/composer-field.tsx'
import { useComposer } from '../../src/composer/use-composer.ts'
import { HostProvider } from '../../src/host.tsx'
import type { PageStore } from '../../src/page/store.ts'
import { createPageStore } from '../../src/page/store.ts'
import type { Small } from '../../src/slots.tsx'
import { SlotsProvider } from '../../src/slots.tsx'
import { beginCall, endCall } from '../../src/voice/call.ts'
import { useHandsFree } from '../../src/voice/hands-free.ts'
import { useVoiceAnswer, VoiceAnswerProvider, yesOrNo } from '../../src/voice/voice-answer.ts'
import { VoiceProvider } from '../../src/voice/voice-context.tsx'
import { openPage } from './page.ts'

/** A little longer than the pause that ends an utterance. */
export const PAUSE_MS = 1400

let root: Root | null = null
const said: string[] = []
const fell: string[] = []
function Question() {
  useVoiceAnswer({
    ...yesOrNo(
      () => void said.push('yes'),
      () => void said.push('no'),
    ),
    expects: ['yes', 'Postgres'],
  })
  return null
}

let composer: ReturnType<typeof useComposer>
function Chat(props: {
  readonly session: SessionView
  readonly asks: string
  readonly fresh: boolean
  readonly halted: boolean
}) {
  const { session, asks, fresh, halted } = props
  composer = useComposer(session, {
    enterSends: true,
    implicitContext: false,
    openModel: () => undefined,
  })
  const written = composer.draft.text !== ''
  const free = useHandsFree({
    session: session.id,
    fresh,
    items: session.items,
    ...composer,
    written,
    covered: asks !== '',
    turn: session.turn,
    place: null,
    known: session.open === 'live',
    halted,
  })
  return asks !== '' ? (
    <VoiceAnswerProvider value={free.setAsks}>
      <Question key={asks} />
    </VoiceAnswerProvider>
  ) : (
    <ComposerField c={composer} commands={[]} activeId={undefined} underWay />
  )
}

/** The computer that hears it: what it was asked for, and what it tells. */
function computerOf(posted: readonly Intent[], store: PageStore) {
  let late = ''
  const starts = () => posted.flatMap((it) => (it.type === 'voice.start' ? [it.id] : []))
  const tells = (words: VoiceSaid, id = starts().at(-1) ?? '') =>
    act(async () => store.receive({ type: 'voice', id, said: words }))
  const hears = (text: string, done: number | null = null) =>
    tells({ at: 'heard', settled: '', open: text, level: 0.5, done })
  return {
    /** How often the message's own microphone opened: the ear for "stop" is told that word. */
    starts: () =>
      posted.filter((it) => it.type === 'voice.start' && !it.phrases.includes('stop')).length,
    /** What the last voice was told is likely to be said. */
    likely: () =>
      posted.flatMap((it) => (it.type === 'voice.start' ? [it.phrases] : [])).at(-1) ?? [],
    types: () => posted.map(({ type }) => type),
    prompts: () => posted.flatMap((it) => (it.type === 'prompt' ? [it.parts] : [])),
    hears,
    /** Says it and falls silent; the computer has not told the last words yet. */
    speaks: async (text: string) => {
      await hears(text)
      await act(async () => Bun.sleep(PAUSE_MS))
      late = starts().at(-1) ?? ''
    },
    /** The last words of the voice that spoke, whatever listens by now. */
    finishes: (text: string) => tells({ at: 'finished', text }, late),
    /** Says it and falls silent, and the computer tells the last words. */
    says: async (text: string) => {
      await hears(text)
      await act(async () => Bun.sleep(PAUSE_MS))
      expect(posted.at(-1)?.type).toBe('voice.finish')
      await tells({ at: 'finished', text })
    },
    /** The texts it was asked to say, and what comes of the last. */
    said: () => posted.flatMap((it) => (it.type === 'voice.say' ? [it] : [])),
    utters: (words: VoiceSaid) =>
      tells(words, posted.flatMap((it) => (it.type === 'voice.say' ? [it.id] : [])).at(-1)),
    comesToNothing: () => tells({ at: 'finished', text: '' }),
    ends: (why: VoiceEnd = 'silent') => tells({ at: 'ended', why }),
  }
}

/** What "Press later" is looked for with: a test says when it was not found. */
let late = Promise.withResolvers<boolean>()

/** The small window over other apps, as its composer takes it: what it is told is in `said`, why a voice ended in `fell`. */
function overApps(): Small {
  fell.length = 0
  late = Promise.withResolvers()
  const window = {
    fell: (why: string) => void fell.push(why),
    told: (command: string) => {
      if (command !== 'insert') said.push(command)
      return command !== 'insert'
    },
    presses: (text: string) =>
      text === 'Press later'
        ? late.promise
        : text.startsWith('Press ')
          ? Promise.resolve(text === 'Press Subscribe')
          : null,
    deed: (text: string) => text === 'Translate.' && said.push('translate') > 0,
    held: false,
    asks: 'Ask',
    names: [],
  }
  return window as unknown as Small
}

/** All that was said in a chat: each time the agent begins to work it is on another message, and answers that by "Done.", or by
 *  what is given. */
function talkOf() {
  let before: readonly unknown[] = []
  let answer: readonly unknown[] = []
  let was = 'idle'
  let turns = 0
  let names = ''
  const named = (items: readonly unknown[]) =>
    items.map((item) => ({ ...(item as object), id: names + (item as { id: string }).id }))
  const now = (
    state: 'idle' | 'running',
    markdown?: string | null,
    after: readonly unknown[] = [],
  ) => {
    if (state !== was && (was = state) === 'running') {
      before = [
        ...before,
        ...answer,
        { echo: 'confirmed', at: turns + 1, id: `k${(turns += 1)}`, parts: [] },
      ]
      answer = [{ id: `a${turns}`, markdown: 'Done.', subagent: null }]
    }
    if (markdown === null) answer = []
    else if (markdown !== undefined)
      answer = [{ id: `a${turns}`, markdown, subagent: null }, ...after]
    return named([...before, ...answer])
  }
  return { now, again: () => void (names += 'again-') }
}

/** Each test its own session: whether one was spoken to is remembered. */
let made = 0
/** `calls`: the person is on a call with it from the start; `fresh`: it is a new chat; `aloud`: the computer can speak;
 *  'cold', and what was said in it is not here until it is told. */
async function small(calls = true, isChat = false, fresh = false, aloud: boolean | 'cold' = false) {
  let open = aloud === 'cold' ? 'opening' : 'live'
  const id = sessionId(`s${(made += 1)}`)
  if (id === null) throw new Error('no id')
  said.length = 0
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  store.host.navigate({ kind: 'session', session: id })
  const node = document.createElement('div')
  document.body.append(node)
  // One chat at a time: another left on the page would be drawn anew with this one's preferences.
  await act(async () => root?.unmount())
  root = createRoot(node)
  const window = overApps()
  let view: VoiceView = {
    engine: { at: 'ready' },
    packs: [],
    languages: ['en'],
    microphone: true,
    speech:
      aloud !== false
        ? { size: 1, state: { at: 'ready' }, languages: ['en', 'ru'], model: null }
        : null,
    hears: null,
  }
  const talk = talkOf()
  const draws = (state: 'idle' | 'running', asks: boolean | string = '', halted = false) =>
    act(async () => {
      const turn = { state, since: 1, stopReason: halted ? 'cancelled' : null }
      const items = talk.now(state)
      const session = { id, open, turn, items, commands: [] } as unknown as SessionView
      root?.render(
        <HostProvider value={store.host}>
          <SlotsProvider
            value={{
              microphone: 'computer',
              ...(isChat ? {} : { small: window }),
            }}
          >
            <VoiceProvider view={view}>
              <Chat
                session={session}
                fresh={fresh}
                halted={halted}
                asks={asks === true ? 'Shall I?' : asks || ''}
              />
            </VoiceProvider>
          </SlotsProvider>
        </HostProvider>,
      )
    })
  if (calls) beginCall(id)
  await draws('idle')
  return {
    id,
    draws,
    /** The agent has written so much of its answer (null, nothing yet), and `after` it is what came then. */
    writes: async (
      markdown: string | null,
      state: 'idle' | 'running' = 'running',
      after: readonly unknown[] = [],
      halted = false,
    ) => {
      open = 'live'
      talk.now(state, markdown, after)
      await draws(state, '', halted)
    },
    /** The chat is read anew, and its agent tells all that was said by other names. */
    retold: () => (talk.again(), draws('idle')),
    /** The computer is there again after its connection went, and tells anew what it hears. */
    returns: async (state: 'idle' | 'running') => {
      view = { ...view }
      await draws(state)
    },
    ...computerOf(posted, store),
    /** What is called "later" is nowhere in the window, as it turns out. */
    findsNone: () => act(async () => late.resolve(false)),
    asksFor: () => document.querySelector('.cm-content')?.getAttribute('aria-placeholder') ?? '',
    /** What a paste, a menu or an input method does to the field with no key told. */
    field: () => EditorView.findFromDOM(node),
  }
}
export function openSpokenChat() {
  const page = openPage()
  globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
  globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
  const realMatch = globalThis.matchMedia
  globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia
  afterEach(async () => {
    await act(async () => root?.unmount())
    root = null
    document.body.innerHTML = ''
    endCall()
  })
  afterAll(async () => {
    globalThis.matchMedia = realMatch
    await page.happyDOM.close()
  })

  /** `of`: what else the key says of itself; `at`: where it is pressed. */
  const press = (key: string, of: object = {}, at: Element = document.body) =>
    act(async () => {
      const event = new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      for (const [name, value] of Object.entries(of)) Object.defineProperty(event, name, { value })
      at.dispatchEvent(event as never)
      return event.defaultPrevented
    })
  return { page, said, fell, small, press, composer: () => composer }
}
