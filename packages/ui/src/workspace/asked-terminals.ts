/**
 * The shells New Terminal asked localixd for, each followed by its own pane until it has an id.
 * A request opens its shell in a pane named for it alone (`term.new` with that pane), so its
 * answer is read there and nowhere else: however late it reaches the page (a phone over the relay
 * hears it a tick or more after the press), it is never confused with the terminal the main pane
 * showed before, and two presses are two shells. Once the shell runs, it is handed to the caller
 * (opened as a document, or split beside a pane); the request's pane lets it go as soon as
 * another pane shows it, so the terminal is never detached in between. A shell that does not
 * start is said and its pane let go.
 */
import type { ShownTerminal, TerminalsView } from '@localix-code/contracts'
import { shownId } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { showToast } from '../toast/store.ts'

/** Where a new shell goes once it runs: the originating session, and an optional split beside. */
export interface Placed {
  readonly session: string
  readonly split: { readonly beside: string; readonly across: boolean } | null
}

interface Asked {
  /** The pane the request's shell opens in, its own. */
  readonly pane: string
  readonly placed: Placed
  /** The shell's id once it runs, handed over and waiting for another pane to show it. */
  readonly id: string | null
}

/** Every request in the page gets a pane no other request or document has. */
let made = 0
const newPane = (): string => `asked-terminal-${++made}`

/** What a request's pane says of it: still starting, failed, or the shell it started. */
type Heard =
  | { readonly at: 'waiting' }
  | { readonly at: 'failed'; readonly why: string }
  | { readonly at: 'started'; readonly id: string }

function heard(shown: ShownTerminal | null): Heard {
  if (shown === null || shown.state.at === 'opening') return { at: 'waiting' }
  if (shown.state.at === 'failed') return { at: 'failed', why: shown.state.why }
  const id = shownId(shown)
  return id === null ? { at: 'waiting' } : { at: 'started', id }
}

/** Whether a pane other than `own` shows terminal `id`. */
const shownElsewhere = (view: TerminalsView, own: string, id: string): boolean =>
  Object.entries(view.panes).some(([pane, shown]) => pane !== own && shownId(shown) === id)

export interface AskedTerminals {
  /** A request is waiting for its shell to start. */
  readonly adding: boolean
  /** Asks for a shell; `post` sends `term.new` for the pane it is given. */
  readonly ask: (placed: Placed, post: (pane: string) => void) => void
}

/**
 * Follows each request in `terminals` (the view's), handing each started shell to `started`
 * (which returns true when the shell is shown now in another pane, or false if the user already
 * moved to another session and the request's pane may be released at once) and letting each
 * request's pane go by `hide` once its shell shows elsewhere or it failed.
 */
export function useAskedTerminals(
  terminals: TerminalsView,
  started: (id: string, placed: Placed) => boolean,
  hide: (pane: string) => void,
): AskedTerminals {
  const [asked, setAsked] = useState<readonly Asked[]>([])
  // The latest of each, so a caller's new functions on each render neither rerun the effect nor
  // let a request's pane go early.
  const live = useRef({ asked, started, hide })
  live.current = { asked, started, hide }
  useEffect(() => {
    if (asked.length === 0) return
    const latest = live.current
    const next: Asked[] = []
    for (const each of asked) {
      if (each.id !== null) {
        const own = terminals.panes[each.pane] ?? null
        const gone = own === null || own.state.at === 'ended' || own.state.at === 'failed'
        if (shownElsewhere(terminals, each.pane, each.id) || gone) latest.hide(each.pane)
        else next.push(each)
        continue
      }
      const now = heard(terminals.panes[each.pane] ?? null)
      if (now.at === 'waiting') next.push(each)
      else if (now.at === 'failed') {
        // A shell the machine could not start says why on every size, not only in a desktop's pane.
        showToast(`No terminal: ${now.why}`, 'error')
        latest.hide(each.pane)
      } else if (latest.started(now.id, each.placed)) {
        next.push({ ...each, id: now.id })
      } else {
        latest.hide(each.pane)
      }
    }
    if (next.length !== asked.length || next.some((each, at) => each !== asked[at])) setAsked(next)
  }, [asked, terminals])
  // A request's pane is let go with the workspace that asked, whatever stage it was at.
  useEffect(
    () => () => {
      const latest = live.current
      for (const each of latest.asked) latest.hide(each.pane)
    },
    [],
  )
  return {
    adding: asked.some((each) => each.id === null),
    ask: (placed, post) => {
      const pane = newPane()
      setAsked((now) => [...now, { pane, placed, id: null }])
      post(pane)
    },
  }
}
