/**
 * A composer, or the small window's, whose person talks by voice: drawn as its agent works, rests and asks, with a
 * computer that tells what was heard. A test file opens it once.
 */
import { afterAll, afterEach, beforeEach, expect } from 'bun:test'
import { EditorView } from '@codemirror/view'
import type { Intent, SessionView, VoiceEnd, VoiceSaid } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { ComposerField } from '../../src/composer/composer-field.tsx'
import { useComposer } from '../../src/composer/use-composer.ts'
import { HostProvider } from '../../src/host.tsx'
import { setPreference } from '../../src/lib/preferences.ts'
import type { PageStore } from '../../src/page/store.ts'
import { createPageStore } from '../../src/page/store.ts'
import type { Small } from '../../src/slots.tsx'
import { SlotsProvider } from '../../src/slots.tsx'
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
function Chat({ session, asks }: { readonly session: SessionView; readonly asks: string }) {
  composer = useComposer(session, {
    enterSends: true,
    implicitContext: false,
    openModel: () => undefined,
  })
  const written = composer.draft.text !== ''
  const free = useHandsFree({
    session: session.id,
    items: session.items,
    ...composer,
    written,
    covered: asks !== '',
    place: document.body,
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
  const hears = (text: string) => tells({ at: 'heard', settled: '', open: text, level: 0.5 })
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
    comesToNothing: () => tells({ at: 'finished', text: '' }),
    ends: (why: VoiceEnd = 'silent') => tells({ at: 'ended', why }),
  }
}

/** Each test its own session: whether one was spoken to is remembered. */
let made = 0
async function small(listens: boolean, isChat = false) {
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
  const told = (command: string) => {
    if (command !== 'insert') said.push(command)
    return command !== 'insert'
  }
  fell.length = 0
  let aside = false
  const windowNow = () => ({ ...window, aside }) as unknown as Small
  const window = {
    fell: (why: string) => void fell.push(why),
    listens,
    told,
    presses: (text: string) =>
      text.startsWith('Press ') ? Promise.resolve(text === 'Press Subscribe') : null,
    deed: (text: string) => text === 'Translate.' && said.push('translate') > 0,
    held: false,
    asks: 'Ask',
    names: [],
  }
  const view = {
    engine: { at: 'ready' },
    packs: [],
    languages: ['en'],
    microphone: true,
  } as const
  let items: readonly unknown[] = []
  const draws = (state: 'idle' | 'running', asks: boolean | string = '') =>
    act(async () => {
      if (state === 'running')
        items = [
          { echo: 'k', parts: [] },
          { id: 'a', markdown: 'Done.' },
        ]
      const turn = { state, since: 1, stopReason: null }
      const session = { id, open: 'live', turn, items, commands: [] } as unknown as SessionView
      root?.render(
        <HostProvider value={store.host}>
          <SlotsProvider
            value={{ microphone: 'computer', ...(isChat ? {} : { small: windowNow() }) }}
          >
            <VoiceProvider view={view}>
              <Chat session={session} asks={asks === true ? 'Shall I?' : asks || ''} />
            </VoiceProvider>
          </SlotsProvider>
        </HostProvider>,
      )
    })
  await draws('idle')
  return {
    draws,
    ...computerOf(posted, store),
    /** The person clicked or typed in the app under the small window, or came back to it; drawn with the next `draws`. */
    goesAside: (is: boolean) => {
      aside = is
    },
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
  beforeEach(() => setPreference('talksBy', 'voice'))
  afterEach(async () => {
    await act(async () => root?.unmount())
    root = null
    document.body.innerHTML = ''
    setPreference('talksBy', 'keyboard')
  })
  afterAll(async () => {
    globalThis.matchMedia = realMatch
    await page.happyDOM.close()
  })

  const press = (key: string) =>
    act(async () => {
      const event = new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      document.body.dispatchEvent(event as never)
      return event.defaultPrevented
    })
  return { page, said, fell, small, press, composer: () => composer }
}
