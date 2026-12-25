/**
 * The connections of the page to one computer elsewhere, as what opens byte streams there needs them
 * (TERM-165, TERM-174): whichever stands (a window kept warm behind the one in front has its own), or
 * the next one. A page of the computer's ports waits a while for it, a film as long as it is open.
 */
import type { StreamSource } from '@localix-code/runtime'
import { Streams } from '@localix-code/transport-relay'

/** How long a page's connection waits for the window's own to the computer to come back. */
const BACK_WITHIN_MS = 10_000

export class Carriers implements StreamSource {
  private made: Streams[] = []
  private readonly coming = new Set<(streams: Streams) => void>()
  private readonly stood = new Set<() => void>()

  /** The streams of a connection being made. */
  next(): Streams {
    const streams = new Streams(() => {
      for (const told of this.stood) told()
    })
    this.made = [...this.made.filter((each) => !each.ended), streams]
    for (const got of this.coming) got(streams)
    return streams
  }

  /** Runs `then` with a connection's streams, now where there is one; null when none came. */
  carry(then: (streams: Streams | null) => void): void {
    const ready = this.standingNow() ?? this.made.findLast((each) => !each.ended)
    if (ready !== undefined) return then(ready)
    const got = (streams: Streams | null): void => {
      clearTimeout(limit)
      this.coming.delete(got)
      then(streams)
    }
    const limit = setTimeout(() => got(null), BACK_WITHIN_MS)
    this.coming.add(got)
    return undefined
  }

  standing(then: (streams: Streams) => void): () => void {
    const told = (): void => {
      const streams = this.standingNow()
      if (streams === undefined) return
      this.stood.delete(told)
      then(streams)
    }
    this.stood.add(told)
    told()
    return () => void this.stood.delete(told)
  }

  private standingNow(): Streams | undefined {
    return this.made.find((each) => each.standing && !each.ended)
  }
}

const carriers = new Map<string, Carriers>()

/** The connections to the account's computer `device`, of every window onto it. */
export function carriersOf(device: string): Carriers {
  const one = carriers.get(device) ?? new Carriers()
  carriers.set(device, one)
  return one
}
