/**
 * Speaking in the window over other apps: the key that calls it, held, is the microphone's; while a voice
 * is heard the window stays where it is, Return and Escape are the voice's, and one that is left leaves in
 * the message what was heard.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { Intent, SessionView, VoiceEnd } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { ComposerField } from '../src/composer/composer-field.tsx'
import { useComposer } from '../src/composer/use-composer.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import type { Small } from '../src/slots.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { spotKeys } from '../src/spot/spot-keys.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { createDictation } from '../src/voice/dictation.ts'
import type { Spoken } from '../src/spot/spot-voice.ts'
import { useVoiceAround } from '../src/voice/voice-around.ts'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
import { openPage } from './support/page.ts'
import { LOOK, machine, opened, shell, turns } from './support/spot.ts'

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

/** A voice that writes down what is done to it. */
function voiced() {
  const did: string[] = []
  const voice: Spoken = {
    dictation: createDictation(),
    finish: () => void did.push('finish'),
    cancel: () => void did.push('cancel'),
    keep: () => void did.push('keep'),
    waits: () => false,
  }
  return { voice, did }
}

test('held before the window is there, it speaks as soon as that opens', () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell({ kind: 'held', is: true })
  tell(opened())
  expect(talk.state()).toMatchObject({ stage: 'open', held: true })
  tell({ kind: 'held', is: false })
  expect(talk.state().held).toBe(false)
})

test('who speaks may click in the app: the window stays, and takes what they point at', async () => {
  const at = machine()
  const other = { ...LOOK, text: 'another' }
  const { port, tell } = shell(() => other)
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  talk.voice.heard(voiced().voice)
  tell({ kind: 'touched', desk: 1 })
  await turns()
  expect(talk.state()).toMatchObject({ stage: 'open', speaks: true, look: other })
  // Silent again, the same click says that they went on with their own work.
  talk.voice.heard(null)
  tell({ kind: 'touched', desk: 1 })
  await turns()
  expect(talk.state().stage).toBe('gone')
})

test('left while a voice is heard, its words are kept first, and the talk with them', () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  const { voice } = voiced()
  talk.voice.heard({ ...voice, keep: () => at.writes('s1', 'half a thought') })
  tell({ kind: 'closed' })
  expect(talk.state()).toMatchObject({ stage: 'gone', speaks: false })
  tell(opened())
  expect([String(talk.state().session), at.written('s1')]).toEqual(['s1', 'half a thought'])
})

test('why a voice ended is said for a while; what the person can mend stays until they speak again', () => {
  const at = machine()
  const { port, tell } = shell()
  const later: (() => void)[] = []
  const talk = new SpotTalk(
    at.store,
    port,
    () => ['en'],
    (run) => {
      later.push(run)
      return () => undefined
    },
  )
  tell(opened())
  talk.voice.fell('silent')
  expect(talk.state().fell).toBe('silent')
  for (const run of later.splice(0)) run()
  expect(talk.state().fell).toBeNull()
  talk.voice.fell('microphone-refused')
  for (const run of later.splice(0)) run()
  expect(talk.state().fell).toBe('microphone-refused')
  talk.voice.heard(voiced().voice)
  expect(talk.state().fell).toBeNull()
})

const press = (key: string, more: { readonly metaKey?: true } = {}, at: Element = document.body) =>
  at.dispatchEvent(
    new page.KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...more,
    }) as unknown as Event,
  )

test('Return and Escape are the voice’s while one is heard, and no button is pressed by a key', () => {
  const { voice, did } = voiced()
  let speaks: Spoken | null = voice
  const stop = spotKeys(true, {
    empty: () => true,
    enter: () => void did.push('enter'),
    deed: (at) => void did.push(`deed ${at}`),
    refuse: () => false,
    voice: () => speaks,
    write: null,
    anew: () => void did.push('anew'),
    list: () => void did.push('list'),
    leave: () => void did.push('leave'),
  })
  press('Enter')
  press('1', { metaKey: true })
  press('Escape')
  expect(did).toEqual(['finish', 'cancel'])
  speaks = null
  press('Enter')
  press('1', { metaKey: true })
  press('Escape')
  stop()
  expect(did.slice(2, 5)).toEqual(['enter', 'deed 0', 'leave'])
})

test('the keys of an open menu are its own: Return picks there, and Escape shuts it alone', () => {
  const { did } = voiced()
  const stop = spotKeys(true, {
    empty: () => true,
    enter: () => void did.push('enter'),
    deed: () => undefined,
    refuse: () => false,
    voice: () => null,
    write: null,
    anew: () => undefined,
    list: () => undefined,
    leave: () => void did.push('leave'),
  })
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  menu.addEventListener('keydown', (event) => event.preventDefault())
  document.body.append(menu)
  press('Enter', {}, menu)
  press('Escape', {}, menu)
  menu.remove()
  stop()
  expect(did).toEqual([])
})

const id = sessionId('s1')
if (id === null) throw new Error('no id')
const SESSION = {
  id,
  open: 'live',
  turn: { state: 'idle', since: 1, stopReason: null },
  commands: [{ name: 'review', description: '', hint: null, skill: false }],
} as unknown as SessionView

let voice: ReturnType<typeof useComposer>['voice']
function Chat({ covered }: { readonly covered: boolean }) {
  const c = useComposer(SESSION, {
    enterSends: true,
    implicitContext: false,
    openModel: () => undefined,
  })
  ;({ voice } = c)
  useVoiceAround(c.voice, covered, SESSION.id)
  return covered ? null : (
    <ComposerField c={c} commands={SESSION.commands} activeId={undefined} underWay />
  )
}

/** The composer in the small window, whose key is held or not. */
async function windowed(languages: readonly string[] = ['en']) {
  const posted: Intent[] = []
  const told: string[] = []
  const store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  store.host.navigate({ kind: 'session', session: id as never })
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const heard: Small['heard'] = (now) => void told.push(now === null ? 'over' : 'heard')
  const fell = (why: VoiceEnd) => void told.push(why)
  const view = {
    engine: { at: 'ready' },
    packs: [
      {
        id: 'en',
        languages: [{ code: 'en', name: 'English' }],
        size: 1,
        state: { at: languages.length > 0 ? 'ready' : 'absent' },
      },
    ],
    languages,
    microphone: true,
    speech: null,
    hears: null,
  } as const
  const draws = (held: boolean, covered = false) =>
    act(async () => {
      const small = { held, heard, fell, asks: 'Ask', names: ['Mail', 'x'.repeat(80)] }
      root?.render(
        <HostProvider value={store.host}>
          <SlotsProvider value={{ microphone: 'computer', small: small as unknown as Small }}>
            <VoiceProvider view={view}>
              <Chat covered={covered} />
            </VoiceProvider>
          </SlotsProvider>
        </HostProvider>,
      )
    })
  const starts = () =>
    posted.flatMap((intent) => (intent.type === 'voice.start' ? [intent] : [])).at(-1)
  return {
    draws,
    told,
    starts,
    posted: () => posted.map(({ type }) => type).filter((type) => type.startsWith('voice.')),
    text: () => store.host.readDraft('s1').text,
    says: (open: string) =>
      act(async () =>
        store.receive({
          type: 'voice',
          id: starts()?.id ?? '',
          said: { at: 'heard', settled: '', open, level: 1, done: null },
        }),
      ),
    ends: (why: VoiceEnd) =>
      act(async () =>
        store.receive({ type: 'voice', id: starts()?.id ?? '', said: { at: 'ended', why } }),
      ),
  }
}

test('the microphone listens as long as the key is held, told what stands under the window', async () => {
  const chat = await windowed()
  await chat.draws(false)
  expect(chat.posted()).toEqual([])
  await chat.draws(true)
  expect(chat.posted()).toEqual(['voice.start'])
  expect(chat.starts()?.phrases).toEqual(['Mail', 'x'.repeat(64), 'review'])
  await chat.draws(false)
  expect(chat.posted()).toEqual(['voice.start', 'voice.finish'])
  expect(chat.told).toEqual(['heard'])
})

test('held with no language here yet, it asks which to bring', async () => {
  const chat = await windowed([])
  await chat.draws(true)
  await chat.draws(false)
  expect(chat.posted()).toEqual([])
  expect(voice.asks).toBe(true)
})

test('a question that takes the field’s place leaves what was heard in the message', async () => {
  const chat = await windowed()
  await chat.draws(true)
  await chat.says('half a thought')
  await chat.draws(true, true)
  expect(chat.posted()).toEqual(['voice.start', 'voice.cancel'])
  expect(chat.text()).toBe('half a thought')
  expect(voice.phase).toBe('idle')
})

test('a voice that ends by itself is said by the window, not as a notice over it', async () => {
  const chat = await windowed()
  await chat.draws(true)
  await chat.ends('silent')
  expect(chat.told).toEqual(['heard', 'silent', 'over'])
})
