/**
 * Who answers is picked by ear: a voice is heard before it is chosen and before anything is downloaded, one at a time; a choice brings
 * what it needs and nothing more; and the first steps can be gone through once more from Settings.
 */
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import type { Intent, VoiceStand, VoiceView } from '@localix-code/contracts'
import { act } from 'react'
import type { ReactNode } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { HostProvider } from '../src/host.tsx'
import { preferences, setPreference } from '../src/lib/preferences.ts'
import { createPageStore } from '../src/page/store.ts'
import { AnswersSection } from '../src/voice/answers-by.tsx'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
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
  speech: { size: 59_000_000, state },
})

async function draw(view: VoiceView, node: ReactNode) {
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
        <VoiceProvider view={view}>{node}</VoiceProvider>
      </HostProvider>,
    ),
  )
}
const press = (label: string) =>
  act(async () => {
    const all = [...document.querySelectorAll<HTMLElement>('button')]
    const found = all.find((it) => (it.getAttribute('aria-label') ?? it.textContent) === label)
    if (found === undefined) throw new Error(`no ${label}`)
    found.click()
    await Bun.sleep(5)
  })
const chosen = () => document.querySelector('[aria-checked="true"][role="radio"]')?.textContent

test('a voice is heard before anything is here, one at a time, and choosing it is what brings it', async () => {
  const view = viewOf({ at: 'absent' })
  await draw(view, <AnswersSection view={view} />)
  expect(chosen()).toBe('Nobody')
  await press('Listen to the Woman')
  await press('Listen to the Man')
  expect([sounds.length, open, posted]).toEqual([2, 1, []])
  await act(async () => void sounds.at(-1)?.dispatchEvent(new Event('ended')))
  expect(open).toBe(0)
  await press('Man')
  expect(posted).toEqual([{ type: 'voice.speech', on: true }])
  expect(preferences().answersBy).toBe('male')
})

test('one that is here is changed with nothing brought, and a page that is left is silent', async () => {
  const view = viewOf({ at: 'ready' })
  await draw(view, <AnswersSection view={view} />)
  expect(chosen()).toBe('Woman')
  await press('Nobody')
  await press('Listen to the Man')
  expect([posted, open]).toEqual([[], 1])
  await act(async () => root?.unmount())
  expect(open).toBe(0)
})

test('gone through once more it begins with what there is, and only Done is left to press', async () => {
  setPreference('answersBy', 'male')
  let closed = 0
  const view = { ...viewOf({ at: 'ready' }), languages: ['ru', 'en'] }
  await draw(view, <VoiceDialog open again close={() => void (closed += 1)} />)
  expect(chosen()).toBe('Man')
  const spoken = document.querySelectorAll('[role="switch"][aria-checked="true"]')
  expect([...spoken].map((row) => row.textContent)).toEqual(['Russian', 'English'])
  await press('Woman')
  await press('Done')
  expect([posted, closed, preferences().answersBy]).toEqual([[], 1, 'female'])
})

test('where the voices are not here yet the step says all it will download', async () => {
  const view = viewOf({ at: 'absent' })
  await draw(view, <VoiceDialog open again close={() => undefined} />)
  await press('Download 59 MB')
  expect(posted).toEqual([{ type: 'voice.speech', on: true }])
})
