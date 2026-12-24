/**
 * The account's computers as a window's list (TERM-150): the relay's rows as the gate read them,
 * read again on the page's events (the page shown or the network back, a connection's end, a
 * computer taken off), and watched while the window is shown: one request the relay holds until
 * the list changes from the revision last read (`?wait=`), asked again as each is answered, so a
 * computer whose remote access is turned on again is noticed with no reload. Nothing is timed
 * (LS-EVT-1): a `304` at the relay's bound asks again at once; a refusal, `429`, `5xx` or no
 * network stops the watch until the page's next event, which reads the list anew. But for one
 * case: a connection waits on a computer that is away (`online`), and an ask failed. The relay
 * restarting says every computer is off and then fails the next ask, and no event of the page comes
 * after it, so the list is asked again, each time later than the last, until it answers. Hidden or
 * signed out (`stop`), the held request is cancelled. One list holds one request at a time: an
 * event while one is held (the page focused, a connection's end) waits for its answer, since it
 * answers as soon as the list changes; only an answer of the list's current run is taken, so a
 * late one never puts an older list back.
 *
 * Each list read is told to every listener, and the entries are made again when what the page
 * knows of them changes (this device's request to the log). A connection to a computer that is
 * away waits until a read finds it on its link (`online`): nothing is tried meanwhile, and the
 * window says where it stands from the entry.
 */
import type { Computer } from '@localix-code/contracts'

import type { Watched } from './account-port.ts'
import type { Listed, MachineSource } from './machine-list.ts'

export interface ComputerListDeps {
  readonly first: readonly Computer[]
  /** The account's computers, read now or held until they change (`SignedIn.watch`). */
  readonly ask: (wait: string | null, signal: AbortSignal) => Promise<Watched>
  /** Whether the window is shown, so a read goes on to hold the list. */
  readonly shown: () => boolean
  /** The window's entries of the computers, as they stand now. */
  readonly entries: (computers: readonly Computer[]) => readonly Listed[]
  /** Runs `ask` once, later with each ask missed in a row; returns how to call it off. Left out,
   *  a wait drawn at random under a bound that doubles from one second to thirty. */
  readonly later?: (missed: number, ask: () => void) => () => void
}

const LATER = { first: 1000, most: 30_000 } as const

const nothing = (): void => undefined

function later(missed: number, ask: () => void): () => void {
  const bound = Math.min(LATER.most, LATER.first * 2 ** Math.min(missed, 16))
  // Half of it at least, so every open window of an account does not ask at once.
  const timer = setTimeout(ask, bound * (0.5 + Math.random() / 2))
  return () => clearTimeout(timer)
}

export interface ComputerList extends MachineSource {
  /** Reads the list now, then, while the window is shown, holds it; resolves once it is read (or,
   *  while a request is held, at its next answer). */
  readonly refresh: () => Promise<void>
  /** The window hidden or signed out: the held request is cancelled, nothing more asked. */
  readonly stop: () => void
  /** The rows as last read. */
  readonly rows: () => readonly Computer[]
  /** The row of `device` once a read finds it on its link: now, or at that read. */
  readonly online: (device: string) => Promise<Computer>
  /** What the page knows of the computers changed: the entries are made again. */
  readonly changed: () => void
}

const on = (row: Computer | undefined): row is Computer => row?.online === true

/** One run of asks: the read and the requests held after it, cancelled together. */
interface Run {
  readonly cancel: AbortController
  /** The read under way, which a second event joins rather than asking again. */
  reading: Promise<void> | null
  /** Events that came while a request was held: told at its next answer, or as the run ends. */
  readonly heard: (() => void)[]
}

/** The rows as last read, told to every listener; and the connections waiting on a computer
 *  that is away, each let go once a read finds it on its link. */
function heldRows(deps: ComputerListDeps) {
  let rows = deps.first
  let entries = deps.entries(rows)
  const heard = new Set<() => void>()
  const waiting = new Map<string, ((row: Computer) => void)[]>()
  const tell = () => {
    entries = deps.entries(rows)
    for (const listener of heard) listener()
  }
  return {
    now: () => entries,
    rows: () => rows,
    tell,
    subscribe: (listener: () => void) => {
      heard.add(listener)
      return () => {
        heard.delete(listener)
      }
    },
    /** A read's rows: told, and each connection waiting on one it found on let go. */
    put: (next: readonly Computer[]) => {
      rows = next
      tell()
      for (const [device, waiters] of waiting) {
        const row = rows.find((each) => each.device === device)
        if (!on(row)) continue
        waiting.delete(device)
        for (const go of waiters) go(row)
      }
    },
    /** A connection waits on a computer that is away. */
    awaited: () => waiting.size > 0,
    online: (device: string): Promise<Computer> => {
      const row = rows.find((each) => each.device === device)
      if (on(row)) return Promise.resolve(row)
      return new Promise((go) => waiting.set(device, [...(waiting.get(device) ?? []), go]))
    },
  }
}

/** An ask made again after one that failed, each later than the last until one is answered. */
function repeats(run: NonNullable<ComputerListDeps['later']>) {
  let [missed, cancel] = [0, nothing]
  return {
    again: (ask: () => void) => {
      cancel()
      cancel = run(missed, ask)
      missed += 1
    },
    answered: () => {
      missed = 0
    },
    off: () => cancel(),
  }
}

/** Lets go whoever waited for the run's next answer. */
function told(run: Run): void {
  for (const go of run.heard.splice(0)) go()
}

export function computerList(deps: ComputerListDeps): ComputerList {
  const held = heldRows(deps)
  const repeat = repeats(deps.later ?? later)
  let run: Run | null = null
  /** A connection waits on the list, and nothing reads it. */
  const wanted = () => run === null && held.awaited() && deps.shown()
  const live = (mine: Run) => run === mine && !mine.cancel.signal.aborted
  const end = (mine: Run) => {
    if (run === mine) run = null
    told(mine)
  }
  /** An ask failed: with a connection waiting and the window shown, the list is asked again. */
  const miss = () => {
    if (wanted()) repeat.again(() => void refresh())
  }
  /** Takes an answer; the revision to hold the list at next, or null to stop. */
  const take = (answer: Watched, asked: string | null): string | null => {
    repeat.answered()
    if (answer === 'ended') return null
    if (answer.computers === null) return answer.revision
    held.put(answer.computers)
    // A relay that names no revision cannot hold the list; one that answers the revision it
    // was asked to wait on would be asked again at once, so it is not.
    return answer.revision === asked ? null : answer.revision
  }
  /** Holds the list at `revision` while the window is shown, each answer taken in turn. */
  const hold = async (mine: Run, revision: string) => {
    let wait: string | null = revision
    while (wait !== null && live(mine) && deps.shown()) {
      const asked: string = wait
      const answer = await deps.ask(asked, mine.cancel.signal).catch(() => null)
      if (!live(mine)) break
      if (answer === null) {
        end(mine)
        return miss()
      }
      wait = take(answer, asked)
      told(mine)
    }
    return end(mine)
  }
  const refresh = (): Promise<void> => {
    if (run?.reading) return run.reading
    // A request held already answers as soon as the list changes: the event waits for it, and
    // no second one is asked (the relay holds a few per account; one more is refused).
    const holding = run
    if (holding !== null) return new Promise((go) => holding.heard.push(go))
    repeat.off()
    const mine: Run = { cancel: new AbortController(), reading: null, heard: [] }
    run = mine
    mine.reading = deps.ask(null, mine.cancel.signal).then(
      (answer) => {
        mine.reading = null
        if (!live(mine)) return
        const next = take(answer, null)
        if (next === null || !deps.shown()) end(mine)
        else void hold(mine, next)
      },
      () => {
        mine.reading = null
        const stopped = !live(mine)
        end(mine)
        if (!stopped) miss()
      },
    )
    return mine.reading
  }
  return {
    now: held.now,
    rows: held.rows,
    subscribe: held.subscribe,
    refresh,
    stop: () => {
      const stopped = run
      repeat.off()
      run?.cancel.abort()
      run = null
      if (stopped !== null) told(stopped)
    },
    online: (device) => {
      const row = held.online(device)
      // The list stopped before anyone waited on it: whoever waits now has it read.
      if (wanted()) void refresh()
      return row
    },
    changed: held.tell,
  }
}
