/**
 * The pure half of this window's `window` tool: the stable keys its tabs are listed under (`f1`
 * for an editor's file, `t2` for a terminal), what an agent types turned into what a terminal
 * reads (a line break is Enter), and the wait for a terminal's output, driven by its output's
 * events and one timeout, never by polling; and the editor's tools with the window's first.
 */
import type { WindowTool } from '@localix-code/runtime'

import type { Toolbox } from './mcp-protocol.ts'

/** Keys of one prefix, given in order and kept while their thing lives. */
export class Keys<T> {
  private readonly byThing = new Map<T, string>()
  private next = 1

  constructor(private readonly prefix: string) {}

  /** The key of `thing`, given now if it has none. */
  of(thing: T): string {
    const known = this.byThing.get(thing)
    if (known !== undefined) return known
    const key = `${this.prefix}${this.next}`
    this.next += 1
    this.byThing.set(thing, key)
    return key
  }

  /** The thing of `key` among `living`; null when it is gone or was never given. */
  find(key: string, living: readonly T[]): T | null {
    return living.find((thing) => this.byThing.get(thing) === key) ?? null
  }

  /** Lets go of what is no longer `living`. */
  keep(living: readonly T[]): void {
    for (const thing of this.byThing.keys()) if (!living.includes(thing)) this.byThing.delete(thing)
  }
}

/** What an agent types, as a terminal reads it: a line break is Enter. */
export const typed = (input: string): string => input.replace(/\r?\n/g, '\r')

/** The most an agent may type at once, as the app allows. */
export const MOST_INPUT = 4096

/** The longest a call waits when it names no wait, and the longest it may ask. */
const SETTLE_MS = 1500
const MOST_WAIT_MS = 30_000

/** How long a call waits: what it asked, within the limit, else the settle. */
export function waitOf(input: Readonly<Record<string, unknown>>): number {
  const asked = input['yield_ms']
  return typeof asked === 'number' && asked >= 100 ? Math.min(asked, MOST_WAIT_MS) : SETTLE_MS
}

export interface Waiting {
  /** The text read now. */
  readonly read: () => string
  /** Calls `heard` on each change of what `read` gives; the returned function stops it. */
  readonly listen: (heard: () => void) => () => void
  readonly after: (ms: number, done: () => void) => () => void
}

/**
 * The text once it shows `wanted` (or once `ms` pass); with nothing wanted, once `ms` pass. True
 * in `shown` when the wanted text came.
 */
export function waitFor(
  source: Waiting,
  wanted: string | null,
  ms: number,
): Promise<{ readonly text: string; readonly shown: boolean }> {
  return new Promise((resolve) => {
    let stops: (() => void)[] = []
    const end = (shown: boolean) => {
      for (const stop of stops) stop()
      stops = []
      resolve({ text: source.read(), shown })
    }
    const check = () => {
      if (wanted !== null && source.read().includes(wanted)) end(true)
    }
    stops = [source.listen(check), source.after(ms, () => end(false))]
    check()
  })
}

/** The editor's tools with the window's first: a call of the window's goes to it. */
export const withWindow = (window: WindowTool, editor: Toolbox): Toolbox => ({
  list: () => [window.info, ...editor.list()],
  call: (name, input) =>
    name === window.info.name ? window.call(input) : editor.call(name, input),
})
