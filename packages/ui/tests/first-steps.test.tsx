/**
 * A window's first steps: every step there is something to say in, in order, on a first start and again from Settings; who went
 * through an earlier start is asked for the languages alone; and what was answered is kept for every client of the computer.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { Intent, PageFlags, VoiceView } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { AgentsProvider } from '../src/agents-context.tsx'
import { goThroughAgain } from '../src/first-run/again.ts'
import { FirstSteps } from '../src/first-run/first-steps.tsx'
import { FlagsProvider } from '../src/flags.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import type { RemoteModel } from '../src/machines/remote-access.tsx'
import { RemoteAccessProvider } from '../src/machines/remote-access.tsx'
import { createPageStore } from '../src/page/store.ts'
import { VoiceProvider } from '../src/voice/voice-context.tsx'
import type { Product } from '../src/welcome/products.ts'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  SVGElement: page.SVGElement,
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  ResizeObserver: class {
    observe(): void {}
    disconnect(): void {}
  },
})
MotionGlobalConfig.skipAnimations = true

let root: Root | null = null
afterEach(async () => {
  await act(async () => {
    root?.unmount()
    goThroughAgain(false)
  })
  document.body.innerHTML = ''
})
afterAll(() => page.happyDOM.close())

const PACK = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Russian' },
]
const voiceOf = (languages: readonly string[]): VoiceView => {
  const state = { at: languages.length > 0 ? 'ready' : 'absent' } as const
  return {
    engine: state,
    packs: [{ id: 'en-ru', languages: PACK, size: 33_000_000, state }],
    languages,
    microphone: true,
    speech: { size: 399_000_000, state, languages: ['en', 'ru'], model: null },
    hears: null,
  }
}
const VOICES = { none: voiceOf([]), ready: voiceOf(['ru']) }

const REMOTE: RemoteModel = {
  on: false,
  link: 'offline',
  address: null,
  account: 'in',
  problem: null,
  signInPage: null,
}

const AGENTS = {
  agents: EMPTY_STATE.agents,
  harnesses: [],
  draftModel: null,
  favourites: [],
}

interface Shown {
  readonly here?: Product
  readonly flags?: PageFlags | null
  readonly voice?: VoiceView | null
  readonly remote?: RemoteModel | null
  readonly denied?: readonly string[]
}

async function draw(at: Shown) {
  const posted: Intent[] = []
  const { host } = createPageStore({
    post: (intent) => void posted.push(intent),
    saved: null,
    save: () => undefined,
  })
  const element = document.createElement('div')
  document.body.append(element)
  root = createRoot(element)
  await shows(host, at)
  return posted
}

/** The window as it is drawn, or drawn again: the computer has told something else since. */
const shows = (host: UiHost, at: Shown) => {
  const { here = 'desktop', flags = {}, voice = VOICES.none, remote = REMOTE, denied = [] } = at
  redraws = (next) => shows(host, { ...at, ...next })
  return act(async () =>
    root?.render(
      <HostProvider value={host}>
        <FlagsProvider value={flags}>
          <RemoteAccessProvider value={remote}>
            <AgentsProvider {...AGENTS} denied={denied}>
              <VoiceProvider view={voice}>
                <FirstSteps here={here} />
              </VoiceProvider>
            </AgentsProvider>
          </RemoteAccessProvider>
        </FlagsProvider>
      </HostProvider>,
    ),
  )
}
let redraws: (next: Shown) => Promise<void> = () => Promise.resolve()

const press = (label: string) =>
  act(async () => {
    const all = [...document.querySelectorAll<HTMLElement>('button')]
    const found = all.find((it) => it.textContent === label)
    if (found === undefined) throw new Error(`no ${label}`)
    found.click()
  })
const step = () => document.querySelector('.lx-welcome-body')?.getAttribute('data-step') ?? null

/** Every step's name, gone through to the end. */
async function walked(): Promise<readonly (string | null)[]> {
  const all: (string | null)[] = []
  for (let at = step(); at !== null && all.length < 12; at = step()) {
    all.push(at)
    await act(async () =>
      document.querySelector<HTMLElement>('.lx-welcome-moves > :last-child')?.click(),
    )
  }
  return all
}

const VOICE = ['languages', 'models', 'words']

test('a first start goes through every step of its place, and what it asked is answered', async () => {
  const posted = await draw({})
  expect(await walked()).toEqual(['here', ...VOICE, 'remote', 'everywhere'])
  const flags = posted.flatMap((intent) => (intent.type === 'flag' ? intent.name : []))
  expect(flags).toEqual(['voice-step', 'remote-access.asked', 'welcome-seen.desktop'])
  expect(posted.map(({ type }) => type)).toContain('voice.add')
})

test('a phone has its own, without what only a computer can turn on', async () => {
  await draw({ here: 'mobile', remote: null })
  expect(document.body.textContent).toContain('Your agents on your phone')
  expect(await walked()).toEqual(['here', ...VOICE, 'everywhere'])
})

test('a device that may not add to the computer is asked for no languages, whatever that hears', async () => {
  const denied = ['daemon.update']
  await draw({ here: 'mobile', remote: null, voice: VOICES.ready, denied })
  expect(await walked()).toEqual(['here', 'everywhere'])
  await act(async () => root?.unmount())
  await draw({ here: 'mobile', remote: null, denied })
  expect(await walked()).toEqual(['here', 'everywhere'])
})

test('from Settings all of them are there again, answered or not, the agents too', async () => {
  const done: PageFlags = {
    'welcome-seen.desktop': true,
    'voice-step': true,
    'remote-access.asked': true,
  }
  await draw({ flags: done, voice: VOICES.ready, remote: { ...REMOTE, on: true } })
  expect(step()).toBeNull()
  await act(async () => goThroughAgain())
  expect(await walked()).toEqual(['here', 'agents', ...VOICE, 'remote', 'everywhere'])
  expect(step()).toBeNull()
})

test('who went through an earlier start is asked for the languages alone, and only with none here', async () => {
  const earlier: PageFlags = { 'remote-access.asked': true }
  await draw({ flags: earlier, voice: VOICES.ready })
  expect(step()).toBeNull()
  const posted = await draw({ flags: earlier })
  expect(step()).toBe('languages')
  await press('Not Now')
  expect(posted).toEqual([{ type: 'flag', name: 'voice-step', on: true }])
  expect(step()).toBeNull()
})

test('nothing shows before the computer has said what was answered', async () => {
  await draw({ flags: null })
  expect(step()).toBeNull()
})

test('with no language chosen the models and the first words are gone past', async () => {
  await draw({})
  await press('Next')
  await act(async () => {
    for (const row of document.querySelectorAll<HTMLElement>(
      '[role="checkbox"][aria-checked="true"]',
    ))
      row.click()
  })
  await press('Without Voice')
  expect(step()).toBe('remote')
})

test('steps that go from under the person as the computer is lost for a moment leave them at the step they were at', async () => {
  await draw({})
  for (const _ of ['here', 'languages']) await press('Next')
  await press('Download 432 MB')
  await press('Next')
  expect(step()).toBe('remote')
  await redraws({ voice: null })
  expect(step()).toBe('remote')
  await press('Next')
  expect(step()).toBe('everywhere')
  await redraws({ voice: null, remote: null })
  expect(step()).toBe('everywhere')
  await redraws({ voice: VOICES.none, remote: REMOTE })
  expect(step()).toBe('everywhere')
  await press('Back')
  await redraws({ voice: null, remote: null })
  // The step itself went: one there is stands in its place, with its ways on.
  expect(step()).toBe('everywhere')
  await press('Start')
  expect(step()).toBeNull()
})

test('a computer that was built without hearing is asked for no languages', async () => {
  const none: VoiceView = {
    ...VOICES.none,
    engine: { at: 'failed', why: 'unsupported' },
    packs: [],
    speech: null,
  }
  const seen: PageFlags = { 'welcome-seen.desktop': true, 'remote-access.asked': true }
  await draw({ flags: seen, voice: none })
  expect(step()).toBeNull()
  await draw({ voice: none })
  expect(await walked()).toEqual(['here', 'remote', 'everywhere'])
})
