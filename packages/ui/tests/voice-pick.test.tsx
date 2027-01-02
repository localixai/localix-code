/**
 * Voice is asked in one way: the languages, and with them the models that hear them and answer in them. Who answers is picked by
 * ear, before anything is downloaded, and is never nobody.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import type { Intent, VoiceStand, VoiceView } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AgentsProvider } from '../src/agents-context.tsx'
import { HostProvider } from '../src/host.tsx'
import { followOtherWindows, preferences, setPreference } from '../src/lib/preferences.ts'
import { createPageStore } from '../src/page/store.ts'
import { AnswersSection } from '../src/voice/answers-by.tsx'
import { VoiceSection } from '../src/voice/settings-voice.tsx'
import { useVoice, VoiceProvider } from '../src/voice/voice-context.tsx'
import { VoiceDialog } from '../src/voice/voice-step.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
globalThis.requestAnimationFrame = (run) => page.requestAnimationFrame(run) as unknown as number
globalThis.cancelAnimationFrame = (at) => page.cancelAnimationFrame(at as never)
const real = { match: globalThis.matchMedia, AudioContext: globalThis.AudioContext }
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia

let open = 0
let sounds: EventTarget[] = []
globalThis.AudioContext = class {
  readonly destination = {}
  constructor() {
    open += 1
  }
  resume = async () => undefined
  close = async () => void (open -= 1)
  decodeAudioData = async (bytes: ArrayBuffer) => ({ bytes: bytes.byteLength })
  createBufferSource = () => {
    const source = Object.assign(new EventTarget(), {
      connect: () => undefined,
      start: () => void sounds.push(source),
    })
    return source
  }
} as unknown as typeof AudioContext

let root: Root | null = null
const posted: Intent[] = []
beforeEach(() => {
  posted.length = 0
  sounds = []
  setPreference('answersBy', 'female')
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = real.match
  globalThis.AudioContext = real.AudioContext
  await page.happyDOM.close()
})

const MODEL = {
  name: 'Nets',
  maker: 'Makers',
  license: 'MIT',
  page: 'https://a.example/nets',
}

const viewOf = (state: VoiceStand): VoiceView => ({
  engine: { at: 'ready' },
  packs: [
    {
      id: 'en-ru',
      languages: [
        { code: 'en', name: 'English' },
        { code: 'ru', name: 'Russian' },
      ],
      size: 33_000_000,
      state: { at: 'ready' },
    },
  ],
  languages: ['en'],
  microphone: true,
  speech: { size: 399_000_000, state, languages: ['en', 'ru'], model: MODEL },
  hears: MODEL,
})

/** A computer that hears nothing yet, and one more language to bring. */
const NONE: VoiceView = {
  ...viewOf({ at: 'absent' }),
  packs: [
    ...viewOf({ at: 'absent' }).packs,
    {
      id: 'zh',
      languages: [{ code: 'zh', name: 'Chinese' }],
      size: 37_000_000,
      state: { at: 'absent' },
    },
  ].map((pack) => ({ ...pack, state: { at: 'absent' } }) as const),
  languages: [],
}

const AGENTS = {
  agents: EMPTY_STATE.agents,
  harnesses: [],
  draftModel: null,
  favourites: [],
}

async function draw(view: VoiceView, node: ReactNode, denied: readonly string[] = []) {
  const store = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const place = document.createElement('div')
  document.body.append(place)
  root = createRoot(place)
  await act(async () =>
    root?.render(
      <HostProvider value={store.host}>
        <AgentsProvider {...AGENTS} denied={denied}>
          <VoiceProvider view={view}>{node}</VoiceProvider>
        </AgentsProvider>
      </HostProvider>,
    ),
  )
}
const words = (it: HTMLElement) => it.getAttribute('aria-label') ?? it.textContent
const press = (label: string) =>
  act(async () => {
    const all = [...document.querySelectorAll<HTMLElement>('button')]
    const found =
      all.find((it) => words(it) === label) ?? all.find((it) => words(it)?.startsWith(label))
    if (found === undefined) throw new Error(`no ${label}`)
    found.click()
    await Bun.sleep(5)
  })
const chosen = () => document.querySelector('[aria-checked="true"][role="radio"]')?.textContent

test('a voice is heard before anything is here, one at a time, and choosing one downloads nothing', async () => {
  const view = viewOf({ at: 'absent' })
  await draw(view, <AnswersSection view={view} />)
  expect(chosen()).toBe('Woman')
  await press('Listen to the Woman')
  await press('Listen to the Man')
  expect([sounds.length, open, posted]).toEqual([2, 1, []])
  await act(async () => void sounds.at(-1)?.dispatchEvent(new Event('ended')))
  expect(open).toBe(0)
  await press('Man')
  expect([posted, preferences().answersBy]).toEqual([[], 'male'])
  await press('Download 399 MB')
  expect(posted).toEqual([{ type: 'voice.speech', on: true }])
})

test('there are two voices and no third choice that is silence; a page that is left is silent', async () => {
  const view = viewOf({ at: 'ready' })
  await draw(view, <AnswersSection view={view} />)
  expect([...document.querySelectorAll('[role="radio"]')].map((it) => it.textContent)).toEqual([
    'Woman',
    'Man',
  ])
  await press('Listen to the Man')
  expect(open).toBe(1)
  await act(async () => root?.unmount())
  expect(open).toBe(0)
})

test('one that was kept as nobody is heard again', () => {
  const was = globalThis.localStorage
  Object.assign(globalThis, { localStorage: page.localStorage })
  page.localStorage.setItem('lx-preferences', JSON.stringify({ answersBy: 'off' }))
  followOtherWindows(page as unknown as EventTarget)
  page.dispatchEvent(Object.assign(new page.Event('storage'), { key: 'lx-preferences' }))
  expect(preferences().answersBy).toBe('female')
  Object.assign(globalThis, { localStorage: was })
})

test('a language brings what hears it and what answers in it, at one press', async () => {
  await draw(NONE, <VoiceDialog open close={() => undefined} />)
  expect(document.querySelectorAll('[role="checkbox"]')).toHaveLength(3)
  await press('Russian')
  await press('Next')
  expect(document.body.textContent).toContain('Nets by Makers')
  await press('Download 432 MB')
  // What hears comes first: the first words are waited for.
  expect(posted).toEqual([
    { type: 'voice.add', pack: 'en-ru', languages: ['en', 'ru'] },
    { type: 'voice.speech', on: true },
  ])
})

test('answers can be left written, and a language the voice does not speak is said to be so', async () => {
  await draw(NONE, <VoiceDialog open close={() => undefined} />)
  await press('Chinese')
  await press('Next')
  expect(document.body.textContent).toContain('In Chinese answers are only written')
  await press('Read answers aloud on a call')
  await press('Download 70 MB')
  expect(posted.map(({ type }) => type)).toEqual(['voice.add', 'voice.add'])
})

const buttons = () => [...document.querySelectorAll<HTMLElement>('button')].map(words)
const Hears = () => <button type="button">{useVoice() === null ? 'Deaf' : 'Hears'}</button>

const buttonsFor = async (view: VoiceView, denied: readonly string[]) => {
  await draw(
    view,
    <>
      <VoiceSection />
      <Hears />
    </>,
    denied,
  )
  const now = buttons()
  await act(async () => root?.unmount())
  return now
}

test('a device that may not add to the computer is offered nothing it would be refused', async () => {
  const here = viewOf({ at: 'absent' })
  const own = await buttonsFor(here, [])
  expect(own).toEqual(expect.arrayContaining(['Add a Language…', 'Download 399 MB', 'Hears']))
  expect(own.some((it) => it?.startsWith('Remove'))).toBe(true)
  // It may still choose among what is here.
  const other = await buttonsFor(here, ['daemon.update'])
  expect(other).toContain('Hears')
  expect(other.filter((it) => /^(Add|Download|Remove|Try)/.test(it ?? ''))).toEqual([])
  expect(await buttonsFor(NONE, ['daemon.update'])).toEqual(['Deaf'])
})
