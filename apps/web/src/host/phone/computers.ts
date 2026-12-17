/**
 * The account's computers as the phone app lists them (TERM-150): the rows the account opened
 * onto, read again each time the app comes back to the front (`wake`: the page shown again as the
 * platform resumes the app, the network back; `followWake`), so a computer that was offline or
 * had its remote access off shows as it is now without a relaunch, and a connection waiting on it
 * goes once a read finds it on its link. The one list of the browser's too (`computer-list.ts`):
 * nothing here times anything (LS-EVT-1).
 */
import type { Computer } from '@localix-code/contracts'

import type { ComputerList } from '../computer-list.ts'
import { computerList, sessionRead } from '../computer-list.ts'
import { relayEntry } from '../machine-list.ts'

/** What the phone's account opened onto: its rows then, and its session to read them again. */
interface Opened {
  readonly computers: readonly Computer[]
  readonly session: { readonly computers: () => Promise<readonly Computer[] | 'ended'> }
}

/** The phone's list, read again at each of `wake`'s moments. */
export function phoneComputers(opened: Opened, wake: (again: () => void) => void): ComputerList {
  const list = computerList({
    first: opened.computers,
    read: sessionRead(opened),
    // The phone joins no log: what it knows of a computer beyond its row is nothing.
    entries: (rows) => rows.map((row) => relayEntry(row, { joining: null, tooOld: false })),
  })
  wake(() => void list.refresh())
  return list
}
