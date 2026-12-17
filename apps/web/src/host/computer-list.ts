/**
 * The account's computers as a window's list (TERM-150): the relay's rows as the gate read them,
 * read again on the page's events (the page shown or the network back, a connection's end, a
 * computer taken off), each told to every listener as it comes, and the entries made again when
 * what the page knows of them changes (this device's request to the log). A connection to a
 * computer that is away waits until a read finds it on its link (`online`): nothing is tried
 * meanwhile and nothing is timed (LS-EVT-1); the window says where it stands from the entry.
 */
import type { Computer } from '@localix-code/contracts'

import type { Listed, MachineSource } from './machine-list.ts'

export interface ComputerListDeps {
  readonly first: readonly Computer[]
  /** Reads the account's computers again; a read that fails keeps the list as it was. */
  readonly read: () => Promise<readonly Computer[]>
  /** The window's entries of the computers, as they stand now. */
  readonly entries: (computers: readonly Computer[]) => readonly Listed[]
}

export interface ComputerList extends MachineSource {
  readonly refresh: () => Promise<void>
  /** The rows as last read. */
  readonly rows: () => readonly Computer[]
  /** The row of `device` once a read finds it on its link: now, or at that read. */
  readonly online: (device: string) => Promise<Computer>
  /** What the page knows of the computers changed: the entries are made again. */
  readonly changed: () => void
}

const on = (row: Computer | undefined): row is Computer => row?.online === true

/** What the account opened onto reads its computers again through: its session. */
interface OpenedSession {
  readonly session: { readonly computers: () => Promise<readonly Computer[] | 'ended'> }
}

/** Reads the account's computers again through the session it opened onto; a session that ended
 *  fails the read, so the list stays as it was and the gate says so. */
export const sessionRead = (opened: OpenedSession) => (): Promise<readonly Computer[]> =>
  opened.session.computers().then((found) => {
    if (found === 'ended') throw new Error('the session ended')
    return found
  })

export function computerList(deps: ComputerListDeps): ComputerList {
  let rows = deps.first
  let entries = deps.entries(rows)
  const heard = new Set<() => void>()
  const waiting = new Map<string, ((row: Computer) => void)[]>()
  const tell = () => {
    entries = deps.entries(rows)
    for (const listener of heard) listener()
  }
  /** Each connection waiting on a computer the last read found on is let go. */
  const release = () => {
    for (const [device, waiters] of waiting) {
      const row = rows.find((each) => each.device === device)
      if (!on(row)) continue
      waiting.delete(device)
      for (const go of waiters) go(row)
    }
  }
  return {
    now: () => entries,
    rows: () => rows,
    subscribe: (listener) => {
      heard.add(listener)
      return () => {
        heard.delete(listener)
      }
    },
    refresh: () =>
      deps.read().then(
        (next) => {
          rows = next
          tell()
          release()
        },
        () => undefined,
      ),
    online: (device) => {
      const row = rows.find((each) => each.device === device)
      if (on(row)) return Promise.resolve(row)
      return new Promise((go) => waiting.set(device, [...(waiting.get(device) ?? []), go]))
    },
    changed: tell,
  }
}
