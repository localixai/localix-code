/**
 * How a host's window names its tabs to an agent: a stable key for each (`f1` for a file, `t2` for
 * a terminal), given in order and kept while the thing lives, and where the person is in a file.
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

/** Lines of a file, from 0, that the person's cursor is on or that they selected. */
interface Place {
  readonly from: number
  readonly to: number
  /** Whether it is a cursor alone. */
  readonly empty: boolean
}

/** Where the person is in a file, for the listing. */
export function placeText({ from, to, empty }: Place): string {
  if (empty) return `line ${to + 1}`
  return from === to ? `a part of line ${to + 1} selected` : `lines ${from + 1}-${to + 1} selected`
}
