/**
 * The pure half of this window's `window` tool: the stable keys its tabs are listed under (`f1`
 * for an editor's file, `t2` for a terminal), and the wait for a terminal's output, driven by
 * its output's events and one timeout, never by polling. What an agent's input reads as is the
 * runtime's (`window/input.ts`), every host's alike.
 */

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
