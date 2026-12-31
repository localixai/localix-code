/**
 * The window over other apps, alone (`?spot=<state>`): the ui's own page of it over a stand-in for
 * the shell and for the machine, told what each would tell for the state: where the person is, what
 * they press, and what the agent has answered by then. Settings' section of it and its first steps are here too.
 */
import type { SpotPort, SpotTold, WingPort } from '@localix-code/ui'
import { askHands, mountSpot, setWing, SpotTalk, UiScope } from '@localix-code/ui'
import {
  beginCall,
  setPreference,
  shrinkCall,
  WingButton,
  WingSection,
} from '@localix-code/ui/catalog'
import { createRoot } from 'react-dom/client'

import { comes, drawn } from './frame.tsx'
import { asksToRun, machineOf } from './spot-machine.ts'
import type { SettingsFrame } from './spot-settings.ts'
import { SETTINGS } from './spot-settings.ts'
import type { SpotFrame } from './spot-states.ts'
import { opened, STATES } from './spot-states.ts'

const none = () => undefined
/** The window's own moments are shorter; an agent may take longer to begin. */
const MOMENT_MS = 10_000
const forever = () => new Promise<never>(none)

/** Settings' section of Wing, or the button that opens it and the first steps it leads to. */
function drawSettings(root: HTMLElement, { steps, there, later }: SettingsFrame): void {
  let tell: Parameters<WingPort['hear']>[0] = none
  // One that runs is on, as the person has it.
  setPreference('wing', there.runs)
  setWing({
    there: () => Promise.resolve(there),
    hear: (heard) => {
      tell = heard
      return none
    },
    on: none,
    full: none,
    open: none,
    from: none,
    lands: none,
    look: none,
    allow: none,
    mayHear: () => Promise.resolve(true),
    now: none,
  })
  const store = machineOf({ label: '', told: null })
  createRoot(root).render(
    <UiScope state={store.snapshot().view} host={store.host} place="editor">
      <div className="catalog-wide">{steps ? <WingButton /> : <WingSection />}</div>
    </UiScope>,
  )
  void (async () => {
    if (steps) (await button(root, '.lx-icon-button'))?.click()
    if (later !== undefined) {
      await button(document.body, '.lx-dialog-card')
      tell({ kind: 'there', there: later })
    }
    if (!steps) await button(root, '[role="switch"]')
    // The switch is this device's preference: the frame leaves none behind.
    localStorage.removeItem('lx-preferences')
  })()
}

async function pressed(root: HTMLElement, name: string): Promise<void> {
  const control = await comes(() =>
    [...root.querySelectorAll<HTMLElement>('.lx-spot-row button, .lx-composer-foot button')].find(
      (each) => each.textContent?.startsWith(name),
    ),
  )
  control?.click()
}

async function pickRow(root: HTMLElement, name: string): Promise<void> {
  const row = await comes(() =>
    [...root.querySelectorAll<HTMLElement>('.lx-in-page [role="option"], [role="menuitem"]')].find(
      (each) => each.textContent?.startsWith(name),
    ),
  )
  row?.click()
}

/** A page of text, a letter and a table. */
const PICTURES = [
  ['#e08a2c', 'M12 13h16M12 18h16M12 23h16M12 28h9'],
  ['#2f7cf6', 'M10 13h20v14H10zM10 14l10 8 10-8'],
  ['#3aa76d', 'M11 12h18v16H11zM11 18h18M11 23h18M18 12v16'],
] as const

/** Some of the menu of the app under it. */
const MENU = [
  { path: ['File', 'New Private Window'], keys: '⇧⌘N', on: true },
  { path: ['File', 'Export as PDF…'], keys: '', on: true },
  { path: ['View', 'Show Reader'], keys: '⇧⌘R', on: true },
] as const

/** An app's picture, as a Mac's are: a rounded square of a colour of its own, with what the app is for. */
const appPicture = (desk: number): string => {
  const [colour, glyph] = PICTURES[desk % PICTURES.length] ?? PICTURES[0]
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect x="3" y="3" width="34" height="34" rx="8" fill="${colour}"/><path d="${glyph}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(icon)}`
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
  if (frame.press !== undefined) await pressed(root, frame.press)
  if (frame.own !== undefined) await says(talk, frame.own)
  if (frame.done) talk.calls(String(talk.state().session), '', false)(true)
  if (frame.anew !== undefined) {
    await begins(talk)
    await says(talk, frame.anew)
  }
  const presses = [
    frame.nowhere && '.lx-code-actions .lx-button',
    frame.sessions && '.lx-spot-switch[aria-haspopup]',
    frame.project && '.lx-spot-project',
  ].filter((each) => typeof each === 'string')
  for (const each of presses) (await button(root, each))?.click()
}

/** The window is left for another app, and maybe opened in a third. */
async function leaves(
  root: HTMLElement,
  { leaves: other, next }: SpotFrame,
  talk: SpotTalk,
  tell: (told: SpotTold) => void,
): Promise<void> {
  if (other !== undefined) {
    talk.leave()
    tell(opened(other, 2))
    await begins(talk)
    await pressed(root, 'Fix')
  }
  if (other !== undefined || next !== undefined) talk.leave()
  if (next !== undefined) tell(opened(next, 3))
}

/** What the first app's agent asks, or the picture it took opened large. */
async function stands(
  root: HTMLElement,
  { asks, enlarges }: SpotFrame,
  first: string | null,
  store: ReturnType<typeof machineOf>,
): Promise<void> {
  if (asks === 'press')
    void askHands(
      String(first),
      'Send the registration to the tax office?\nPress “Submit registration” in Safari',
      'Press',
    )
  const asking = Object.values(store.snapshot().view.open).find(({ id }) => id === first)
  if (asks === 'run' && asking !== undefined) {
    const turn = { ...asking.turn, state: 'waiting' } as const
    const waits = { ...asking, asks: asksToRun(), turn }
    store.receive({ type: 'ops', ops: [{ op: 'session.open', session: waits }] })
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
  // As its own page is (`apps/web` `card.tsx`): the room's width says nothing of the window's type.
  document.documentElement.dataset['frame'] = ''
  const store = machineOf(frame)
  let tell: (told: SpotTold) => void = none
  const port: SpotPort = {
    again: () => Promise.resolve(null),
    icon: (desk) => Promise.resolve(appPicture(desk)),
    hear: (heard) => {
      tell = heard
      if (frame.told !== null) queueMicrotask(() => heard(frame.told as SpotTold))
      return none
    },
    around: () => Promise.resolve({ before: '', after: '', page: '' }),
    commands: () => Promise.resolve(MENU),
    choose: () => Promise.resolve(),
    files: () => Promise.resolve([]),
    shot: () => Promise.resolve({ kind: 'unseen' }),
    put: frame.nowhere ? () => Promise.resolve({ kind: 'nowhere' }) : forever,
    size: none,
    open: none,
    leave: none,
    release: none,
    silent: none,
    bring: none,
    go: forever,
    where: forever,
    drag: none,
    home: none,
    allow: none,
    voices: none,
    keep: forever,
    unkeep: none,
    warn: none,
  }
  // What stands only for a moment is over at once, and the frame is of what stays.
  const talk = new SpotTalk(store, port, undefined, (run, ms) => {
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
    await leaves(root, frame, talk, (told) => tell(told))
    await stands(root, frame, first, store)
    shrinkCall(frame.calls === 'card')
    if (frame.speaks) tell({ kind: 'held', is: true })
    if (frame.fell !== undefined) talk.voice.fell(frame.fell)
    if (frame.more !== undefined) {
      const dots = await comes(() => root.querySelector<HTMLElement>('[aria-label="More"]'))
      dots?.click()
      if (frame.more !== '') await pickRow(root, frame.more)
    }
    if (frame.types !== undefined) {
      const input = await comes(() =>
        root.querySelector<HTMLElement>('.lx-composer [contenteditable], .lx-composer textarea'),
      )
      input?.focus()
      document.execCommand('insertText', false, frame.types)
    }
    await drawn()
    document.documentElement.dataset['pressed'] = ''
  })()
}
