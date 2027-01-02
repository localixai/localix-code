/**
 * The window over other apps, alone (`?spot=<state>`): the ui's own page of it over a stand-in for
 * the shell and for the machine, told what each would tell for the state: what
 * the person asks, and what the agent has answered by then. Settings' section of it is here too.
 */
import type { SpotPort, SpotTold } from '@localix-code/ui'
import { mountSpot, setSmallWindow, SpotTalk, UiScope } from '@localix-code/ui'
import {
  beginCall,
  edgeOf,
  setPreference,
  shrinkCall,
  SmallWindowSection,
} from '@localix-code/ui/catalog'
import { createRoot } from 'react-dom/client'

import { comes, drawn } from './frame.tsx'
import { NOTCH } from './shelf-frame.tsx'
import { asksToRun, machineOf } from './spot-machine.ts'
import type { SettingsFrame } from './spot-settings.ts'
import { NO_SHELL, SETTINGS } from './spot-settings.ts'
import type { SpotFrame } from './spot-states.ts'
import { opened, STATES } from './spot-states.ts'

const none = () => undefined
/** The window's own moments are shorter; an agent may take longer to begin. */
const MOMENT_MS = 10_000

/** Settings' section of it. */
function drawSettings(root: HTMLElement, { on }: SettingsFrame): void {
  setPreference('smallWindow', on)
  setSmallWindow(NO_SHELL)
  const store = machineOf({ label: '', told: null })
  createRoot(root).render(
    <UiScope state={store.snapshot().view} host={store.host} place="editor">
      <div className="catalog-wide">
        <SmallWindowSection />
      </div>
    </UiScope>,
  )
  // The switch is this device's preference: the frame leaves none behind.
  void button(root, '[role="switch"]').then(() => localStorage.removeItem('lx-preferences'))
}

const button = (root: HTMLElement, selector: string) =>
  comes(() => root.querySelector<HTMLElement>(selector) ?? undefined)

/** The window's session, once it is there; `but`: another one than that. */
async function sessionOf(talk: SpotTalk, but: string | null = null) {
  for (;;) {
    const { session } = talk.state()
    if (session !== null && session !== but) return session
    await drawn()
  }
}

async function begins(talk: SpotTalk): Promise<void> {
  const { session } = talk.state()
  talk.anew()
  await sessionOf(talk, session)
}

/** Words of the person's own, as they send them. */
async function says(talk: SpotTalk, text: string): Promise<void> {
  const session = await sessionOf(talk)
  const parts = [{ kind: 'text', text }] as const
  talk.post({ type: 'prompt', session, key: `own-${text.length}` as never, parts })
  await drawn()
}

/** What is asked in it, and what is opened then. */
async function asked(root: HTMLElement, frame: SpotFrame, talk: SpotTalk): Promise<void> {
  if (frame.own !== undefined) await says(talk, frame.own)
  if (frame.anew !== undefined) {
    await begins(talk)
    await says(talk, frame.anew)
  }
  const presses = [
    frame.sessions && '.lx-spot-switch[aria-haspopup]',
    frame.project && '.lx-spot-project',
  ].filter((each) => typeof each === 'string')
  for (const each of presses) (await button(root, each))?.click()
}

/** The window is left, and another session begun in it and left, and maybe it is opened again. */
async function leaves(
  { leaves: isLeft, next }: SpotFrame,
  talk: SpotTalk,
  tell: (told: SpotTold) => void,
): Promise<void> {
  if (isLeft) {
    talk.leave()
    tell(opened(2))
    await begins(talk)
    await says(talk, 'Draft a reply to the invoice')
  }
  if (isLeft || next) talk.leave()
  if (next) tell(opened(3))
}

/** What the first session's agent asks, or the picture it took opened large. */
async function stands(
  root: HTMLElement,
  { asks, enlarges }: SpotFrame,
  first: string | null,
  store: ReturnType<typeof machineOf>,
): Promise<void> {
  const asking = Object.values(store.snapshot().view.open).find(({ id }) => id === first)
  if (asks === 'run' && asking !== undefined) {
    const turn = { ...asking.turn, state: 'waiting' } as const
    const waits = { ...asking, asks: asksToRun(), turn }
    const rows = store
      .snapshot()
      .view.sessions.map((row) =>
        row.id === asking.id ? { ...row, turn: 'waiting' as const } : row,
      )
    store.receive({
      type: 'ops',
      ops: [
        { op: 'sessions', rows, listing: 'complete' },
        { op: 'session.open', session: waits },
      ],
    })
  }
  if (!enlarges) return
  // Its step is opened first, as a person would.
  for (let step = 0; step < 4 && root.querySelector('.lx-tool-shot-trigger') === null; step += 1) {
    const folded = [...root.querySelectorAll<HTMLElement>('.lx-log [aria-expanded="false"]')]
    folded.at(-1)?.click()
    await drawn()
  }
  ;(await button(root, '.lx-tool-shot-trigger'))?.click()
}

export function drawSpot(root: HTMLElement, name: string): void {
  root.className = 'lx-ground catalog-page'
  const settings = SETTINGS[name]
  if (settings !== undefined) return drawSettings(root, settings)
  const frame = STATES[name]
  if (frame === undefined) return
  root.className = 'catalog-screen'
  root.dataset['at'] = 'right'
  // As its own page is (`apps/web` `card.tsx`): the room's width says nothing of the window's type.
  document.documentElement.dataset['frame'] = ''
  const store = machineOf(frame)
  let tell: (told: SpotTold) => void = none
  let placed = ''
  /** Past those a frame tells by itself. */
  let opening = 10
  const port: SpotPort = {
    hear: (heard) => {
      tell = heard
      if (frame.told !== null) queueMicrotask(() => heard(frame.told as SpotTold))
      return none
    },
    // The shell gives it the whole of an edge.
    stands: ({ deep, edge }) => {
      const isUpright = edge === 'left' || edge === 'right'
      const long = isUpright ? innerHeight : innerWidth
      const notch = edge === 'notch' ? NOTCH : null
      const said = `${deep} ${long}`
      if (said === placed) return
      placed = said
      root.dataset['at'] = edgeOf(edge)
      queueMicrotask(() =>
        tell({ kind: 'place', place: { deep, long, middle: long / 2, dock: 0, notch } }),
      )
    },
    open: (how) => queueMicrotask(() => tell(opened((opening += 1), how))),
    leave: none,
    parts: none,
    home: none,
    voices: none,
    warn: none,
  }
  // What stands only for a moment is over at once, and the frame is of what stays.
  const talk = new SpotTalk(store, port, (run, ms) => {
    const stays = ms > MOMENT_MS || frame.fell !== undefined
    const timer = setTimeout(run, stays ? Math.max(ms, MOMENT_MS) : 0)
    return () => clearTimeout(timer)
  })
  mountSpot(root, { store, port, talk, microphone: 'computer' })
  void (async () => {
    await drawn()
    if (frame.calls !== undefined) beginCall(await sessionOf(talk))
    await asked(root, frame, talk)
    const first = talk.state().session
    await leaves(frame, talk, (told) => tell(told))
    await stands(root, frame, first, store)
    shrinkCall(frame.calls === 'card')
    if (frame.speaks) tell({ kind: 'held', is: true })
    if (frame.fell !== undefined) talk.voice.fell(frame.fell)
    if (frame.types !== undefined) {
      const input = await comes(() =>
        root.querySelector<HTMLElement>('.lx-composer [contenteditable], .lx-composer textarea'),
      )
      input?.focus()
      document.execCommand('insertText', false, frame.types)
    }
    await drawn()
    // What goes back into the shelf is gone, and only what stays is looked at.
    await comes(() => (root.querySelectorAll('.lx-shelf-lies').length < 2 ? root : undefined))
    document.documentElement.dataset['pressed'] = ''
  })()
}
