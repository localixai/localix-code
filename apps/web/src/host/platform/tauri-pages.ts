/**
 * The in-app browser over the macOS shell (TERM-136, `pages`; `src-tauri/src/platform/macos/
 * pages`): the ui's `WebPages` as the shell's commands, and what each page tells this window as
 * the shell's one event, `page`, of five kinds: its state, an address it asked a window for
 * (opened here as a page tab of its own, `openInside`), a file it led to (offered in
 * its state to the person's own browser), where a find stands and what a pick came
 * to (each matched to its ask by a number: the element's evidence, the page's address and title,
 * and the load it was picked on). A page's state is kept as told, with the load it shows
 * (`epoch`, new at each navigation the page commits), so a follower hears the last one at once;
 * until the first, the address it was opened at, loading, with no load yet.
 */
import type { FindAsk, Found, PageState, PickedElement, WebPages } from '@localix-code/ui'

/** What the pick answers: the element's evidence and the page it was on (`PickedElement`). */
type Picked = PickedElement | null

/** What the shell tells this window of its pages (`teller.rs`, `Told`). */
export type Told =
  | { readonly kind: 'state'; readonly id: string; readonly state: PageState }
  | { readonly kind: 'new'; readonly id: string; readonly url: string }
  | {
      readonly kind: 'file'
      readonly id: string
      readonly url: string
      readonly name: string
    }
  | { readonly kind: 'found'; readonly id: string; readonly ask: number; readonly found: Found }
  | { readonly kind: 'picked'; readonly id: string; readonly ask: number; readonly picked: Picked }

/** What the pages take of the shell, given so a test can play it. */
export interface PagesShell {
  readonly invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>
  /** Hears this window's `page` events. */
  readonly listen: (heard: (told: Told) => void) => void
  /** Opens an address as a page tab of its own, where the window can (`openInside`). */
  readonly openTab: (url: string) => void
  readonly warn: (text: string) => void
}

const NONE: Found = { at: 0, total: 0 }

/** A page's state before the shell told any: its first address, loading. */
const opening = (url: string): PageState => ({
  url,
  title: '',
  loading: true,
  back: false,
  forward: false,
  failed: null,
  epoch: null,
})

/** Asks answered later by an event that names them, each kept with its page; `none` is the
 *  answer of one whose page closed, or that the shell refused. */
function answers<T>(none: T) {
  const waiting = new Map<number, { readonly id: string; readonly done: (value: T) => void }>()
  return {
    wait: (id: string, ask: number, start: () => Promise<unknown>): Promise<T> =>
      new Promise<T>((done) => {
        waiting.set(ask, { id, done })
        start().catch(() => {
          waiting.delete(ask)
          done(none)
        })
      }),
    answer: (ask: number, value: T) => {
      waiting.get(ask)?.done(value)
      waiting.delete(ask)
    },
    settle: (id: string) => {
      for (const [ask, one] of waiting) {
        if (one.id !== id) continue
        one.done(none)
        waiting.delete(ask)
      }
    },
  }
}

export function tauriPages(shell: PagesShell): WebPages {
  const states = new Map<string, PageState>()
  // The pages opened and not yet closed, apart from `states`: a state told late for a page closed
  // does not bring it back.
  const opened = new Set<string>()
  const followers = new Map<string, Set<(state: PageState) => void>>()
  const finds = answers<Found>(NONE)
  const picks = answers<Picked>(null)
  let asks = 0
  const call = (command: string, args: Record<string, unknown>) =>
    shell.invoke(command, args).catch((error: unknown) => {
      shell.warn(`a page's ${command.replace('page_', '')}: ${String(error)}`)
      throw error
    })
  const quiet = (command: string, args: Record<string, unknown>) =>
    void call(command, args).catch(() => undefined)
  const tell = (id: string, state: PageState) => {
    if (!opened.has(id)) return
    states.set(id, state)
    for (const follower of followers.get(id) ?? []) follower(state)
  }
  const hearers: { readonly [K in Told['kind']]: (told: Extract<Told, { kind: K }>) => void } = {
    state: ({ id, state }) => {
      // A file offered beside a page stays offered while that same load is shown.
      const before = states.get(id)
      const kept = before?.offer !== undefined && before.epoch === state.epoch && !state.loading
      tell(id, kept ? { ...state, offer: before.offer } : state)
    },
    new: ({ url }) => shell.openTab(url),
    file: ({ id, url, name }) => {
      const now = states.get(id)
      if (now !== undefined) tell(id, { ...now, offer: { url, name } })
    },
    found: ({ ask, found }) => finds.answer(ask, found),
    picked: ({ ask, picked }) => picks.answer(ask, picked),
  }
  // Each kind's own hearer; the union's member for a kind, which TS cannot pick for an index. The
  // agent's hands' kinds are theirs (`tauri-hands.ts`).
  shell.listen((said) => {
    if (Object.hasOwn(hearers, said.kind)) (hearers[said.kind] as (told: Told) => void)(said)
  })
  return {
    open: (id, url) => {
      opened.add(id)
      if (!states.has(id)) states.set(id, opening(url))
      quiet('page_open', { id, url })
    },
    close: (id) => {
      opened.delete(id)
      finds.settle(id)
      picks.settle(id)
      states.delete(id)
      followers.delete(id)
      quiet('page_close', { id })
    },
    place: (id, place) => quiet('page_place', { id, place }),
    go: (id, to) => quiet('page_go', { id, to }),
    follow: (id, heard) => {
      const own = followers.get(id) ?? new Set()
      followers.set(id, own)
      own.add(heard)
      const now = states.get(id)
      if (now !== undefined) heard(now)
      return () => {
        own.delete(heard)
        if (own.size === 0 && followers.get(id) === own) followers.delete(id)
      }
    },
    find: (id, find: FindAsk) => {
      asks += 1
      const ask = asks
      return finds.wait(id, ask, () => call('page_find', { id, find, ask }))
    },
    size: (id, size) => quiet('page_size', { id, size }),
    pick: (id) => {
      asks += 1
      const ask = asks
      return picks.wait(id, ask, () => call('page_pick', { id, ask }))
    },
    live: () => [...opened],
  }
}
