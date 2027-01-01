/**
 * The first words, as somebody new to it has them: said in the step that waited for the languages and shown there, sent to nobody; what
 * keeps them from being heard is said there too; and who went on with something else is told once, wherever they are by then.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import type { Intent, VoiceSaid, VoiceStand, VoiceView } from '@localix-code/contracts'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { HostProvider } from '../src/host.tsx'
import type { PageStore } from '../src/page/store.ts'
import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { dismissToast, toastNow } from '../src/toast/store.ts'
import { came, takesTelling } from '../src/voice/comes-later.ts'
import { VoiceSection } from '../src/voice/settings-voice.tsx'
import { VoiceCame } from '../src/voice/voice-came.tsx'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
import { VoiceDialog } from '../src/voice/voice-step.tsx'
import { setWing } from '../src/wing/wing-on.ts'
import type { WingPort } from '../src/wing/wing-port.ts'
import { openPage } from './support/page.ts'
import { PAUSE_MS } from './support/spoken-chat.tsx'

const page = openPage()
const real = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia

let root: Root | null = null
let store: PageStore
let posted: Intent[] = []
beforeEach(() => {
  posted = []
  store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const place = document.createElement('div')
  document.body.append(place)
  root = createRoot(place)
})
afterEach(async () => {
  await act(async () => root?.unmount())
  document.body.innerHTML = ''
  came()
  takesTelling('ready')
  dismissToast(toastNow()?.id ?? 0)
})
afterAll(async () => {
  globalThis.matchMedia = real
  await page.happyDOM.close()
})

const COMING: VoiceStand = { at: 'coming', got: 1, size: 33_000_000 }
const READY: VoiceStand = { at: 'ready' }
const viewOf = (pack: VoiceStand, speech: VoiceStand = { at: 'absent' }): VoiceView => ({
  engine: READY,
  packs: [
    { id: 'en', languages: [{ code: 'en', name: 'English' }], size: 33_000_000, state: pack },
  ],
  languages: pack.at === 'ready' ? ['en'] : [],
  microphone: true,
  speech: { size: 399_000_000, state: speech, languages: ['en'], model: null },
  hears: null,
})

/** Draws it, or draws it again as the computer tells anew what it has. */
const draws = (view: VoiceView, node: ReactNode) =>
  act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <SlotsProvider value={{ microphone: 'computer' }}>
          <VoiceProvider view={view}>
            {node}
            <VoiceCame />
          </VoiceProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
const steps = <VoiceDialog open at="words" close={() => undefined} />

const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (it) => (it.getAttribute('aria-label') ?? it.textContent) === label,
  )
const press = (label: string) =>
  act(async () => {
    const found = button(label)
    if (found === undefined) throw new Error(`no ${label}`)
    found.click()
  })
const title = () => document.querySelector('#lx-welcome-title')?.textContent
const said = () => document.querySelector('[role="status"]')?.textContent
const started = () => posted.flatMap((it) => (it.type === 'voice.start' ? [it.id] : []))
const tells = (words: VoiceSaid) =>
  act(async () => store.receive({ type: 'voice', id: started().at(-1) ?? '', said: words }))
const hears = (open: string) => tells({ at: 'heard', settled: '', open, level: 0.5, done: null })

test('they are said as soon as a language is here, a pause ends them, and they go to nobody', async () => {
  await draws(viewOf(COMING, COMING), steps)
  expect(title()).toBe('Your Languages Are Coming')
  expect([button('Speak'), button('Continue in Background')?.disabled]).toEqual([undefined, false])
  // The voice for answers is still on its way.
  await draws(viewOf(READY, COMING), steps)
  expect(title()).toBe('Say Something')
  expect(document.body.textContent).toContain('Voice for Answers')
  await press('Speak')
  await hears('open the door')
  expect([title(), document.querySelector('.lx-voice-words')?.textContent]).toEqual([
    'Listening…',
    'open the door',
  ])
  await act(async () => Bun.sleep(PAUSE_MS))
  expect(posted.at(-1)?.type).toBe('voice.finish')
  await tells({ at: 'finished', text: 'Open the door.' })
  expect([title(), said()]).toEqual(['Your Voice Works', '“Open the door.”'])
  expect(document.body.textContent).toContain('Under the message field')
  expect(posted.map(({ type }) => type)).toEqual(['voice.start', 'voice.finish'])
})

test('no word, and a microphone that is refused, are said in the step, with what mends them', async () => {
  const allowed: string[] = []
  const shell = {
    there: () => Promise.resolve({ reads: true, sees: true }),
    hear: () => () => undefined,
    on: () => undefined,
    full: () => undefined,
    allow: (what: string) => void allowed.push(what),
  }
  const gone = setWing(shell as unknown as WingPort)
  await draws(viewOf(READY), steps)
  await press('Speak')
  await press('Stop')
  await tells({ at: 'finished', text: ' ' })
  expect(title()).toBe('Didn’t Catch That')
  await press('Speak Again')
  await tells({ at: 'ended', why: 'microphone-refused' })
  expect(title()).toBe('The microphone is not allowed')
  expect(toastNow()).toBeNull()
  await press('Allow…')
  expect(allowed).toEqual(['hears'])
  await press('Speak Again')
  expect(started()).toHaveLength(3)
  gone()
})

test('Escape drops the voice and leaves the steps; the microphone shuts as they are left', async () => {
  let left = 0
  await draws(viewOf(READY), <VoiceDialog open at="words" close={() => (left += 1)} />)
  await press('Speak')
  await hears('open')
  const escape = new page.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
  await act(async () => void document.body.dispatchEvent(escape as unknown as Event))
  expect([left, title(), posted.at(-1)?.type]).toEqual([0, 'Say Something', 'voice.cancel'])
  await press('Speak')
  await act(async () => root?.render(null))
  expect(posted.at(-1)?.type).toBe('voice.cancel')
})

test('left to come by itself, it is told once as it is here, one press from the first words', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(viewOf({ at: 'absent' }), chooses)
  await press('Next')
  await press('Download 432 MB')
  await draws(viewOf(COMING), chooses)
  expect(title()).toBe('Your Languages Are Coming')
  await draws(viewOf(COMING), null)
  expect(toastNow()).toBeNull()
  await draws(viewOf(READY, COMING), null)
  expect(toastNow()).toMatchObject({ text: 'You can speak now', look: 'done' })
  await act(async () => toastNow()?.action?.run())
  expect(title()).toBe('Say Something')
  await press('Not Now')
  dismissToast(toastNow()?.id ?? 0)
  await draws(viewOf(READY, READY), null)
  expect(toastNow()).toBeNull()
})

test('one that did not come is told with why, and the same languages are asked for again', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(viewOf({ at: 'absent' }), chooses)
  await press('Next')
  await press('Download 432 MB')
  await draws(viewOf(COMING), null)
  posted.length = 0
  await draws(viewOf({ at: 'failed', why: 'offline' }), null)
  expect(toastNow()).toMatchObject({
    text: 'Your languages did not come',
    detail: 'The download stopped: no connection.',
  })
  await act(async () => toastNow()?.action?.run())
  expect(posted).toEqual([{ type: 'voice.add', pack: 'en', languages: ['en'] }])
})

test('nobody is told that they can speak before anything is here, and one the computer refused says why', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(viewOf({ at: 'absent' }), chooses)
  await press('Next')
  await press('Download 432 MB')
  await draws(viewOf({ at: 'absent' }), null)
  expect(toastNow()).toBeNull()
  await draws(viewOf({ at: 'failed', why: 'refused' }), null)
  expect(toastNow()).toMatchObject({
    text: 'Your languages did not come',
    detail: 'This device may not add to that computer.',
  })
})

/** English is here, and French stands so. */
const withFrench = (state: VoiceStand): VoiceView => {
  const view = viewOf(READY, READY)
  const french = { id: 'fr', languages: [{ code: 'fr', name: 'French' }], size: 9e6, state }
  return { ...view, packs: [...view.packs, french], languages: ['en'] }
}

test('one that was taken away on its way is told as stopped, and later news is not taken for its end', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(viewOf({ at: 'absent' }), chooses)
  await press('Next')
  await press('Download 432 MB')
  await draws(viewOf(COMING), chooses)
  await draws(viewOf(COMING), null)
  // Another device takes it away, or the computer is started anew before its end.
  await draws(viewOf({ at: 'absent' }), null)
  expect(toastNow()).toMatchObject({
    text: 'Your languages did not come',
    detail: 'The download stopped before its end.',
  })
  dismissToast(toastNow()?.id ?? 0)
  await draws({ ...viewOf({ at: 'absent' }) }, null)
  expect(toastNow()).toBeNull()
})

test('who takes it away here is told nothing of it, now or when somebody else brings it', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(viewOf({ at: 'absent' }), chooses)
  await press('Next')
  await press('Download 432 MB')
  await draws(viewOf(COMING), <VoiceSection />)
  await press('Stop Downloading English')
  expect(posted.at(-1)).toEqual({ type: 'voice.remove', pack: 'en' })
  for (const state of [{ at: 'absent' }, COMING, READY] as const) {
    await draws(viewOf(state), null)
    expect([state.at, toastNow()]).toEqual([state.at, null])
  }
})

test('a second language that did not come is told as such, though the first is here', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(withFrench({ at: 'absent' }), chooses)
  // By its own name too, which stands beside the English one.
  await press('FrenchFrançais')
  await press('Next')
  await press('Download 9 MB')
  await draws(withFrench(COMING), null)
  await draws(withFrench({ at: 'failed', why: 'space' }), null)
  expect(toastNow()).toMatchObject({
    text: 'Your languages did not come',
    detail: 'There is no room for it on the computer.',
  })
})

test('one that was told as lost, and came after all, is told as here', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  await draws(viewOf({ at: 'absent' }), chooses)
  await press('Next')
  await press('Download 432 MB')
  await draws(viewOf({ at: 'failed', why: 'offline' }), null)
  expect(toastNow()?.text).toBe('Your languages did not come')
  dismissToast(toastNow()?.id ?? 0)
  // The same end is not told again.
  await draws({ ...viewOf({ at: 'failed', why: 'offline' }) }, null)
  expect(toastNow()).toBeNull()
  await draws(viewOf(COMING), null)
  await draws(viewOf(READY), null)
  expect(toastNow()?.text).toBe('You can speak now')
})

test('a step that waits for one that was taken away says that it has stopped', async () => {
  const chooses = <VoiceDialog open close={() => undefined} />
  const away = viewOf({ at: 'absent' })
  await draws(away, chooses)
  await press('Next')
  await press('Download 432 MB')
  // The computer has said nothing of it yet.
  expect(title()).toBe('Your Languages Are Coming')
  await draws(viewOf(COMING), chooses)
  await draws(viewOf({ at: 'absent' }), chooses)
  expect([title(), said()]).toEqual([
    'Your Languages Did Not Come',
    'The download stopped before its end.',
  ])
})

test('a download begun in another window and stopped there is told as stopped, with what brings it', async () => {
  // This window has asked for nothing: it was opened while the language was on its way.
  await draws(viewOf(COMING), steps)
  await draws(viewOf({ at: 'absent' }), steps)
  expect([title(), button('Speak') === undefined]).toEqual(['Your Languages Did Not Come', true])
  await press('Try Again')
  expect(posted.at(-1)).toMatchObject({ type: 'voice.speech' })
  expect(posted.map(({ type }) => type)).toContain('voice.add')
})

test('a step that is open says it itself, and what came with nobody asking here is not told', async () => {
  await draws(viewOf(COMING), steps)
  await draws(viewOf({ at: 'failed', why: 'space' }), steps)
  expect([title(), said()]).toEqual([
    'Your Languages Did Not Come',
    'There is no room for it on the computer.',
  ])
  await press('Try Again')
  expect(title()).toBe('Your Languages Did Not Come')
  await draws(viewOf(COMING), steps)
  await draws(viewOf(READY), steps)
  await draws(viewOf(READY), null)
  expect(toastNow()).toBeNull()
})
