/**
 * A message spoken into the composer: what is heard stands in the field at the caret and is no part
 * of the message until it is final; Done puts the final words there as one change, Escape puts
 * nothing, and a voice that falls leaves what was heard. The computer's side is played by hand.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import type { Intent, SessionView, VoiceSaid } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { ComposerField } from '../src/composer/composer-field.tsx'
import { Toolbar } from '../src/composer/toolbar.tsx'
import { useComposer } from '../src/composer/use-composer.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { encoded, loudness, refusalOf } from '../src/voice/page-microphone.ts'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
import { openPage } from './support/page.ts'
import { QUIET } from './support/quiet-voice.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
const realMatch = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia
let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = realMatch
  await page.happyDOM.close()
})

const id = sessionId('s1')
if (id === null) throw new Error('no id')
const SESSION = {
  id,
  open: 'live',
  turn: { state: 'idle', since: 1, stopReason: null },
  commands: [{ name: 'review', description: '', hint: null, skill: false }],
} as unknown as SessionView
const HERE = {
  engine: { at: 'ready' },
  packs: [],
  languages: ['en'],
  microphone: true,
  speech: null,
  hears: null,
} as const
const SLOTS = { microphone: 'computer' } as const

const nothing = (): void => undefined

let composer: ReturnType<typeof useComposer>
function Chat() {
  composer = useComposer(SESSION, {
    enterSends: true,
    implicitContext: false,
    openModel: () => undefined,
  })
  return <ComposerField c={composer} commands={SESSION.commands} activeId={undefined} underWay />
}

async function spoken(draft: string, caret: number) {
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  store.host.navigate({ kind: 'session', session: id as never })
  store.host.writeDraft('s1', { text: draft, parts: [] })
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <SlotsProvider value={SLOTS}>
          <VoiceProvider view={HERE}>
            <Chat />
          </VoiceProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  const view = EditorView.findFromDOM(node)
  if (view === null) throw new Error('no field')
  await act(async () => view.dispatch({ selection: { anchor: caret } }))
  await act(async () => composer.voice.start())
  const voice = posted.flatMap((intent) => (intent.type === 'voice.start' ? [intent.id] : []))[0]
  return {
    view,
    text: () => view.state.doc.toString(),
    shown: () => node.querySelector('.lx-voice-words')?.textContent ?? '',
    posted: () => posted.map(({ type }) => type).filter((type) => type.startsWith('voice.')),
    says: (said: VoiceSaid, of = voice ?? '') =>
      act(async () => store.receive({ type: 'voice', id: of, said })),
    key: (key: string) =>
      act(async () => {
        const event = new page.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
        view.contentDOM.dispatchEvent(event as unknown as Event)
      }),
  }
}

const hears = (open: string): VoiceSaid => ({
  at: 'heard',
  settled: '',
  open,
  level: 0.8,
  done: null,
})

test('what is heard stands at the caret, and is the message once it is final', async () => {
  const chat = await spoken('Fix it please', 6)
  await chat.says(hears('and add a tech'))
  expect(chat.shown()).toBe(' and add a tech')
  expect(chat.text()).toBe('Fix it please')
  await chat.key('Enter')
  expect(chat.posted()).toEqual(['voice.start', 'voice.finish'])
  await chat.says({ at: 'finished', text: 'and add a test' })
  expect(chat.text()).toBe('Fix it and add a test please')
  expect(chat.shown()).toBe('')
  expect(composer.voice.phase).toBe('idle')
  await act(async () => void undo(chat.view))
  expect(chat.text()).toBe('Fix it please')
})

test('Escape puts nothing into the message', async () => {
  const chat = await spoken('Fix it', 6)
  await chat.says(hears('and more'))
  await chat.key('Escape')
  expect(chat.posted()).toEqual(['voice.start', 'voice.cancel'])
  expect([chat.text(), chat.shown()]).toEqual(['Fix it', ''])
})

test('a voice that falls leaves what was heard', async () => {
  const chat = await spoken('', 0)
  await chat.says(hears('half a thought'))
  await chat.says({ at: 'ended', why: 'offline' })
  expect(chat.text()).toBe('half a thought')
})

test('another voice’s words are not this one’s', async () => {
  const chat = await spoken('', 0)
  await chat.says(hears('not mine'), 'other')
  expect(chat.shown()).toBe('')
})

test('Speak stands beside the one thing to do now, a call, Send or Stop, and recording leaves only Done', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const { host } = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const buttons = async (now: { stop?: true; ready?: true; phase?: 'listening' }) => {
    const bar = {
      harnesses: [],
      settings: EMPTY_STATE.settings,
      sent: 0,
      queues: false,
      modelOpen: false,
      press: nothing,
      mention: nothing,
      command: nothing,
      restore: nothing,
      setModelOpen: nothing,
      stop: now.stop ?? false,
      ready: now.ready ?? false,
    }
    const session = { ...SESSION, options: [], items: [], usage: null } as unknown as SessionView
    await act(async () =>
      root?.render(
        <HostProvider value={host}>
          <SlotsProvider value={SLOTS}>
            <VoiceProvider view={HERE}>
              <Toolbar
                {...bar}
                session={session}
                voice={{ ...QUIET, phase: now.phase ?? 'idle' }}
              />
            </VoiceProvider>
          </SlotsProvider>
        </HostProvider>,
      ),
    )
    return [...node.querySelectorAll('button')]
      .filter((one) => one.closest('[inert]') === null)
      .map((one) => one.getAttribute('aria-label') ?? '')
      .filter((name) => /^(Call|Speak|Send|Done|Stop|Cancel)/.test(name))
  }
  expect(await buttons({})).toEqual(['Speak', 'Call'])
  expect(await buttons({ ready: true })).toEqual(['Speak', 'Send'])
  expect(await buttons({ phase: 'listening' })).toEqual(['Done (Enter)'])
  expect(await buttons({ stop: true })).toEqual(['Speak', 'Stop (Escape)'])
})

test('sound goes as 16-bit samples, and its loudness as a share', () => {
  expect(atob(encoded(new Float32Array([0, 1, -1, 2])))).toBe('\0\0\xFF\x7F\x01\x80\xFF\x7F')
  expect(loudness(new Float32Array(1024))).toBe(0)
  expect(loudness(new Float32Array(1024).fill(0.1))).toBeCloseTo(0.8, 5)
})

test('a computer with no microphone is not said to refuse one', () => {
  // As the Mac's own engine says it: an error of its own class.
  class OverconstrainedError {
    readonly name = 'OverconstrainedError'
  }
  expect(refusalOf(new OverconstrainedError())).toBe('no-microphone')
  expect(refusalOf(new DOMException('', 'NotFoundError'))).toBe('no-microphone')
  expect(refusalOf(new DOMException('', 'NotAllowedError'))).toBe('microphone-refused')
})
