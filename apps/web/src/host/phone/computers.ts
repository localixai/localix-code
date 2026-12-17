/**
 * The account's computers as the phone app lists them (TERM-150): the one list of the browser's
 * too (`computer-list.ts`), watched while the app is in front, so a computer that was offline or
 * had its remote access off shows as it is now without a relaunch, and a connection waiting on it
 * goes once the list finds it on its link. Each time the app comes back to the front (`wake`: the
 * page shown again as the platform resumes the app, the network back) the list is read again;
 * behind the others (`hidden`) the held request is let go. Nothing here times anything (LS-EVT-1).
 */
import type { Computer } from '@localix-code/contracts'

import type { ComputerList, ComputerListDeps } from '../computer-list.ts'
import { computerList, sessionAsk } from '../computer-list.ts'
import { relayEntry } from '../machine-list.ts'

/** What the phone's account opened onto: its rows then, and its session to watch them. */
interface Opened {
  readonly computers: readonly Computer[]
  readonly session: { readonly watch: ComputerListDeps['ask'] }
}

/** The app's window as the list hears it. */
interface AppPage {
  /** Calls `again` at each moment the app comes back to the front. */
  readonly wake: (again: () => void) => void
  /** Calls `stop` each time the app goes behind the others. */
  readonly hidden: (stop: () => void) => void
  /** Whether the app is in front now. */
  readonly shown: () => boolean
}

/** The phone's list, watched while the app is in front. */
export function phoneComputers(opened: Opened, page: AppPage): ComputerList {
  const list = computerList({
    first: opened.computers,
    ask: sessionAsk(opened),
    shown: page.shown,
    // The phone joins no log: what it knows of a computer beyond its row is nothing.
    entries: (rows) => rows.map((row) => relayEntry(row, { joining: null, tooOld: false })),
  })
  page.wake(() => {
    list.stop()
    void list.refresh()
  })
  page.hidden(list.stop)
  if (page.shown()) void list.refresh()
  return list
}
