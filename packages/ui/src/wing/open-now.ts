/**
 * What is open in the window, told to the shell for the small window (docs/ui.md "Over other apps"), which goes on with it: the open chat, its folder, its agent, its model and its thought level, or the
 * new chat's. Told once it has stood a second, since a session is made ready by it and a person passes
 * through chats, and at once as they leave the window; again as it changes and as the window comes in
 * front, of several the last one in front being the one meant. A chat still opening is told by its
 * row, so the project before it is never meant. Nothing is told while that is off.
 */
import type { OptionView } from '@localix-code/contracts'

import { effortOption } from '../composer/model/model-catalog.ts'
import type { PageStore } from '../page/store.ts'
import { chatOf } from '../workspace/route.ts'
import type { Later } from '../workspace/when-linked.ts'
import type { WingNow } from './wing-port.ts'
import { followWing, wingOn } from './wing-on.ts'

const SETTLE_MS = 1000

const settled: Later = (run) => {
  const timer = setTimeout(run, SETTLE_MS)
  return () => clearTimeout(timer)
}

const nothing = () => {}
const NOTHING: WingNow = { session: null, project: null, harness: null, options: [] }

/** A select's value as a session starts with it; none where it is not chosen. */
const startOf = (option: OptionView | null | undefined): WingNow['options'] =>
  option && 'choices' in option && option.value !== ''
    ? [{ option: option.id, value: option.value }]
    : []

/** What a chat with these options starts another with. */
export const startsOf = (options: readonly OptionView[]): WingNow['options'] => [
  ...startOf(options.find((option) => option.category === 'model')),
  ...startOf(effortOption(options)),
]

type Snapshot = ReturnType<PageStore['snapshot']>

/** The open chat, by its row while it is still opening; the new chat's where none is. */
function chatNow({ view, route }: Snapshot): WingNow {
  const id = chatOf(route)
  if (id === null) {
    const { harness, options } = view.draft
    return { session: null, project: null, harness, options: startsOf(options) }
  }
  const chat = Object.values(view.open).find((each) => each.id === id)
  const row = view.sessions.find((each) => each.id === id)
  const known = [chat, row].flatMap((each) => each ?? [])
  return {
    session: id,
    project: known.find(({ cwd }) => cwd)?.cwd ?? null,
    harness: known.find(({ harness }) => harness !== null)?.harness?.id ?? null,
    options: startsOf(chat?.options ?? []),
  }
}

/** What is open, in the window's project where no chat says another. */
function openNow(shown: Snapshot): WingNow {
  const chat = chatNow(shown)
  return { ...chat, project: chat.project ?? shown.view.workspace.folders[0]?.path ?? null }
}

/**
 * Tells `tell` what is open in `store`; `here` says whether its computer is this one, since a chat of
 * another is none of this one's. The returned call stops.
 */
export function followOpenNow(
  store: PageStore,
  here: boolean,
  tell: (now: WingNow) => void,
  {
    later = settled,
    front = globalThis,
  }: { readonly later?: Later; readonly front?: EventTarget } = {},
): () => void {
  let told = ''
  let waits = ''
  let stopWait = nothing
  let due: (() => void) | null = null
  const again = () => {
    const now = wingOn() ? (here ? openNow(store.snapshot()) : NOTHING) : null
    const said = now === null ? '' : JSON.stringify(now)
    if (said === waits) return
    waits = said
    stopWait()
    stopWait = nothing
    due = null
    if (now === null || said === told) return
    due = () => {
      due = null
      told = said
      tell(now)
    }
    stopWait = later(() => due?.())
  }
  const anew = () => {
    stopWait()
    due = null
    told = waits = ''
    again()
  }
  /** The person goes to another app, where the small window opens with this very chat. */
  const left = () => {
    stopWait()
    due?.()
  }
  again()
  front.addEventListener('focus', anew)
  front.addEventListener('blur', left)
  const stops = [store.subscribe(again), followWing(anew)]
  return () => {
    front.removeEventListener('focus', anew)
    front.removeEventListener('blur', left)
    stopWait()
    for (const stop of stops) stop()
  }
}
