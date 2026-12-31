/**
 * Speaking a message (`?voice=<state>`): the composer while it listens, over a stand-in for the
 * computer that tells what a real engine told (`voice-heard.ts`) at its own pace; Settings' section
 * and the first steps; and a question answered aloud, by who talks by voice. `at=<ms>` stops the voice at that moment, for a still picture;
 * `repeat` begins it again for who watches;
 * `from=page` records with the page's own microphone and hears nothing.
 */
import { story, VOICES } from '@localix-code/fixtures'
import { createPageStore, mount, setWing, UiScope } from '@localix-code/ui'
import { beginCall, VoiceDialog, VoiceSection, WelcomeOver } from '@localix-code/ui/catalog'
import { createRoot } from 'react-dom/client'

import { comes, sized } from './frame.tsx'
import { computer, LAST } from './voice-computer.ts'

type View = keyof typeof VOICES

interface Frame {
  readonly label: string
  readonly view: View
  readonly draws: Draws
  /** The chat it is in; the microphone opens there by itself. */
  readonly chat?: string
}

export const VOICE_FRAMES: Readonly<Record<string, Frame>> = {
  speak: { label: 'Speaking, as it goes', view: 'ready', draws: 'composer' },
  waits: { label: 'On a call, waiting for a word', view: 'ready', draws: 'composer', chat: 'long' },
  permission: { label: 'A permission, aloud', view: 'ready', draws: 'composer', chat: 'run-ask' },
  question: { label: 'A question, aloud', view: 'ready', draws: 'composer', chat: 'questions' },
  form: { label: 'A form, aloud', view: 'ready', draws: 'composer', chat: 'form' },
  first: { label: 'The microphone, no language yet', view: 'none', draws: 'composer' },
  add: { label: 'Adding a language', view: 'none', draws: 'add' },
  'add-coming': { label: 'Adding, on its way', view: 'coming', draws: 'add' },
  'add-here': { label: 'Adding to what is here', view: 'ready', draws: 'add' },
  words: { label: 'The first words', view: 'ready', draws: 'words' },
  'words-coming': { label: 'The first words, on their way', view: 'coming', draws: 'words' },
  'words-half': { label: 'The first words, answers on their way', view: 'half', draws: 'words' },
  'words-failed': { label: 'The first words, not brought', view: 'failed', draws: 'words' },
  welcome: { label: 'The first steps, a computer', view: 'none', draws: 'welcome' },
  'welcome-phone': { label: 'The first steps, a phone', view: 'none', draws: 'phone' },
  settings: { label: 'Settings, no language yet', view: 'none', draws: 'settings' },
  'settings-ready': { label: 'Settings, languages here', view: 'ready', draws: 'settings' },
  'settings-many': { label: 'Settings, every state', view: 'many', draws: 'settings' },
}

type Draws = 'composer' | 'add' | 'words' | 'welcome' | 'phone' | 'settings'

export const VOICE_FIT = {
  composer: 'window',
  add: 'page',
  words: 'page',
  welcome: 'page',
  phone: 'page',
  settings: 'page',
} as const

const none = (): void => undefined

/** A Mac's own window over other apps, which the system does not let read them yet. */
const WING: Parameters<typeof setWing>[0] = {
  there: () => Promise.resolve({ reads: false, sees: false }),
  hear: () => none,
  on: none,
  full: none,
  open: none,
  from: none,
  lands: none,
  look: none,
  now: none,
  allow: none,
  mayHear: () => Promise.resolve(true),
}

/** What a frame of its own shows, beside the composer. */
const PAGES = {
  add: <VoiceDialog open close={() => undefined} />,
  words: <VoiceDialog open at="words" close={() => undefined} />,
  welcome: <WelcomeOver here="desktop" done={() => undefined} again />,
  phone: <WelcomeOver here="mobile" done={() => undefined} />,
  settings: <VoiceSection />,
} as const

/** The agent has just answered, where nothing is asked: that is listened after. */
async function answers(store: ReturnType<typeof createPageStore>): Promise<void> {
  const [session] = Object.values(store.snapshot().view.open)
  if (session === undefined) return
  beginCall(session.id)
  if (session.asks.length > 0) return
  const at = (state: 'running' | 'idle') => {
    const turn = { ...session.turn, state }
    store.receive({ type: 'ops', ops: [{ op: 'session.open', session: { ...session, turn } }] })
  }
  await comes(() => document.querySelector('[aria-label="Speak"]'))
  at('running')
  await new Promise((drawn) => setTimeout(drawn, 100))
  at('idle')
}

export function drawVoice(root: HTMLElement, name: string, query: URLSearchParams): void {
  const frame = VOICE_FRAMES[name] ?? VOICE_FRAMES['speak']
  if (frame === undefined) return
  sized(query)
  const { chat } = frame
  const chosen = story(chat ?? 'composer', Date.now())
  // One that opened by itself hears nothing, unless a moment is asked for.
  const until = Number(query.get('at') ?? (chat === undefined ? LAST : -1))
  const post = computer((message) => store.receive(message), until)
  const store = createPageStore({
    post,
    saved: { route: chosen.route, drafts: chosen.drafts ?? {} },
    save: () => undefined,
  })
  const state = { ...chosen.state, voice: VOICES[frame.view], flags: {} }
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state }] })
  store.receive({ type: 'ops', ops: chosen.beats.flatMap((beat) => beat.ops) })
  const drawn = PAGES[frame.draws as keyof typeof PAGES]
  if (drawn === undefined) {
    root.className = 'catalog-frame'
    mount(root, store, query.get('from') === 'page' ? {} : { microphone: 'computer' })
    if (chat !== undefined) return void answers(store)
    void comes(() => document.querySelector<HTMLElement>('[aria-label="Speak"]')).then((button) =>
      button?.click(),
    )
    // Begun again a while after its last word, for who watches it.
    if (query.has('repeat')) setTimeout(() => location.reload(), LAST + 3000)
    return
  }
  if (frame.draws === 'welcome') setWing(WING)
  root.className = 'lx-ground catalog-page'
  createRoot(root).render(
    <UiScope state={state} host={store.host} place="editor" slots={{ microphone: 'computer' }}>
      <div className="catalog-wide catalog-groups">{drawn}</div>
    </UiScope>,
  )
}
