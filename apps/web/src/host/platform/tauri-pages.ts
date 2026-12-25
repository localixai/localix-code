/**
 * The in-app browser over the macOS shell (TERM-136, `pages`; `src-tauri/src/platform/macos/
 * pages`): the ui's `WebPages` as the shell's commands, and what each page tells this window as
 * the shell's one event, `page`, of six kinds: its state, an address it asked a window for
 * (opened here as a page tab of its own, `openInside`), a file it led to (offered in
 * its state to the person's own browser), where a find stands and what a pick came
 * to (each matched to its ask by a number: the element's evidence, the page's address and title,
 * and the load it was picked on). A page's state is kept as told, with the load it shows
 * (`epoch`, new at each navigation the page commits), so a follower hears the last one at once;
 * until the first, the address it was opened at, loading, with no load yet.
 */
import { onThisDevice } from '@localix-code/ui'
import type {
  FindAsk,
  Found,
  PageStands,
  PageState,
  PickedElement,
  WebPages,
} from '@localix-code/ui'

import { pageAsks } from './page-asks.ts'
import { tauriOver } from './tauri-over.ts'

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
  | {
      readonly kind: 'found'
      readonly id: string
      readonly ask: number
      readonly found: Found
    }
  | {
      readonly kind: 'picked'
      readonly id: string
      readonly ask: number
      readonly picked: Picked
    }
  | ({ readonly kind: 'stands'; readonly id: string } & PageStands)

/** What the pages take of the shell, given so a test can play it. */
export interface PagesShell {
  readonly invoke: (command: string, args: Record<string, unknown>) => Promise<unknown>
  /** Hears this window's `page` events. */
  readonly listen: (heard: (told: Told) => void) => void
  /** Opens an address page `by` asked a window for as a page tab of its own, where the window
   *  can (`openInside`). */
  readonly openTab: (url: string, by: string) => void
  /** Asks the person about an address, by the link's menu: a page of the internet wants a window on
   *  this device's own (`localhost`), which is a server of the computer's, and its word alone opens
   *  none. */
  readonly askTab: (url: string) => void
  readonly warn: (text: string) => void
  /** Brings the keys from a page to the window (`WebPages.keys`). */
  readonly keys: () => void
  /** Whether the shell cuts an opening in a page for what the ui draws over it (`cuts` of its place). */
  readonly cuts: boolean
}

/** Page `by`, at `from`, asks a window for `url`: opened, or asked about where the address is of this
 *  device and the page is none of its own. */
function wanted(shell: PagesShell, url: string, by: string, from = ''): void {
  if (onThisDevice(url) && !onThisDevice(from)) shell.askTab(url)
  else shell.openTab(url, by)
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

export function tauriPages(shell: PagesShell): WebPages {
  const states = new Map<string, PageState>()
  // The pages opened and not yet closed: a state told late for one closed does not bring it back.
  const opened = new Set<string>()
  const followers = new Map<string, Set<(state: PageState) => void>>()
  // One whose page closed, that was let go or that the shell refused comes to nothing.
  const asks = pageAsks()
  const finds = asks<Found>(() => NONE)
  const picks = asks<Picked>(() => null)
  const call = (command: string, args: Record<string, unknown>) =>
    shell.invoke(command, args).catch((error: unknown) => {
      shell.warn(`a page's ${command.replace('page_', '')}: ${String(error)}`)
      throw error
    })
  const quiet = (command: string, args: Record<string, unknown>) =>
    void call(command, args).catch(() => undefined)
  const noted = tauriOver()
  const tell = (id: string, state: PageState) => {
    if (!opened.has(id)) return
    states.set(id, state)
    for (const follower of followers.get(id) ?? []) follower(state)
  }
  const hearers: {
    readonly [K in Told['kind']]: (told: Extract<Told, { kind: K }>) => void
  } = {
    state: ({ id, state }) => {
      // A file offered beside a page stays offered while that same load is shown.
      const before = states.get(id)
      const kept = before?.offer !== undefined && before.epoch === state.epoch && !state.loading
      tell(id, kept ? { ...state, offer: before.offer } : state)
    },
    new: ({ id, url }) => wanted(shell, url, id, states.get(id)?.url),
    file: ({ id, url, name }) => {
      const now = states.get(id)
      if (now !== undefined) tell(id, { ...now, offer: { url, name } })
    },
    found: ({ ask, found }) => finds.answer(ask, found),
    picked: ({ ask, picked }) => picks.answer(ask, picked),
    stands: ({ id, on, box, width }) => noted.stood(id, { on, box, width }),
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
      finds.stop(id, 'closed')
      picks.stop(id, 'closed')
      states.delete(id)
      followers.delete(id)
      quiet('page_close', { id })
    },
    place: (id, place, revision) => quiet('page_place', { id, place, revision }),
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
    find: (id, find: FindAsk) => finds.wait(id, (ask) => call('page_find', { id, find, ask })),
    size: (id, size) => quiet('page_size', { id, size }),
    pick: (id) => picks.wait(id, (ask) => call('page_pick', { id, ask })),
    marks: (id, marks) => quiet('page_marks', { id, marks }),
    unpick: (id) => {
      picks.stop(id, 'let go')
      quiet('page_unpick', { id })
    },
    keys: shell.keys,
    ...(shell.cuts ? { over: noted.over } : {}),
    live: () => [...opened],
  }
}
