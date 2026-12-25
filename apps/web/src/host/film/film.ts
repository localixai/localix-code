/**
 * A film of a computer in the page (TERM-174): whatever its player asks, from any place and as often
 * as it likes, answered from what is remembered (`shelf.ts`) and, past that, from the computer. An
 * ask of the player is no longer an ask of the computer: one within what a read is already bringing
 * waits for it, and a read runs only up to what is held already, so nothing is read twice. At most two
 * reads stand (the player that wants the index at the end first leaves the one from the start going),
 * and at most four asks, the oldest let go for a new one: a player may forget one without a word.
 *
 * A read brings more only while some ask waits for it, so the player's pace is the link's, and what
 * stands on its way is the connection's pace alone. One that is cut goes on where it was as an ask
 * waits. The first starts with the film, before the player asks.
 */
import type { FileHeard, FileReading, FileSpan, ReadEnd, Stamp } from '@localix-code/contracts'
import type { Playing } from '@localix-code/ui'

import type { Run } from './enough.ts'
import { enough, thin, withHeld } from './enough.ts'
import type { FilmShelf, Shelf } from './shelf.ts'
import { BLOCK } from './shelf.ts'

const READS = 2
const ASKS = 4
/** How often a read may be cut one after another with nothing come before it is given up. */
const BARREN = 5

/** A read of the computer: the bytes from `from` to before `at` are here. */
interface Read {
  readonly from: number
  at: number
  /** Where what is held already begins; none, the file's end. */
  readonly to: number | null
  /** The block being filled. */
  block: Uint8Array
  reading: FileReading | null
  /** The newest ask it was wanted by. */
  by: number
  barren: number
}

interface Asked {
  readonly number: number
  readonly to: number
  at: number
  /** The most one answer holds. */
  most: number
  wait: {
    readonly got: (bytes: Uint8Array | null) => void
    readonly no: (why: Error) => void
  } | null
}

/** One ask of the player. */
export interface Ask {
  /** The next bytes, at most `most`; null once all were given or the ask was let go. Rejects where none can come. */
  readonly next: (most: number) => Promise<Uint8Array | null>
  readonly close: () => void
}

export interface FilmParts {
  readonly read: (span: FileSpan, heard: FileHeard) => FileReading
  readonly shelf: Shelf
  /** The file is another now: this film gives no more. */
  readonly changed: () => void
  /** The most the first read brings before the player asks. */
  readonly first?: number
  readonly clock?: () => number
}

const blockOf = (at: number): number => Math.floor(at / BLOCK)

export class Film {
  /** The file as it was opened; rejects when it could not be. */
  readonly known: Promise<Stamp>
  /** How many bytes the player was given. */
  given = 0
  private stamp: Stamp | null = null
  private readonly shelf: FilmShelf
  private readonly clock: () => number
  private reads: Read[] = []
  private asks: Asked[] = []
  private count = 0
  private now: Playing | null = null
  private run: Run | null = null
  /** Since when the player has enough; null while it is given what it asks. */
  private held: number | null = null
  private over: Error | null = null
  private open!: { readonly ok: (stamp: Stamp) => void; readonly no: (why: Error) => void }

  constructor(private readonly parts: FilmParts) {
    this.shelf = parts.shelf.film()
    this.clock = parts.clock ?? (() => performance.now())
    this.known = new Promise((ok, no) => (this.open = { ok, no }))
    this.known.catch(() => undefined)
    this.begin(0, 0, parts.first)
  }

  /** The bytes from `from` up to but not with `to`. */
  ask(from: number, to: number): Ask {
    this.count += 1
    const asked: Asked = { number: this.count, at: from, to, most: 0, wait: null }
    this.asks.push(asked)
    if (this.asks.length > ASKS) this.leave(this.asks[0])
    return {
      next: (most) =>
        new Promise((got, no) => {
          if (this.over !== null) return no(this.over)
          if (asked.at >= to || !this.asks.includes(asked)) return got(null)
          asked.most = most
          asked.wait = { got, no }
          return this.serve()
        }),
      close: () => {
        this.leave(asked)
        this.serve()
      },
    }
  }

  /** How the player stands now. */
  told(now: Playing): void {
    this.now = now
    if (now.seeks) this.run = null
    this.serve()
  }

  stop(): void {
    this.end(new Error('the film was closed'))
  }

  private end(why: Error): void {
    if (this.over !== null) return
    this.over = why
    this.open.no(why)
    for (const read of this.reads.splice(0)) read.reading?.close()
    this.refuse(why)
    this.shelf.clear()
  }

  private refuse(why: Error): void {
    for (const asked of this.asks) {
      const { wait } = asked
      asked.wait = null
      wait?.no(why)
    }
  }

  private leave(asked: Asked | undefined): void {
    if (asked === undefined) return
    this.asks = this.asks.filter((each) => each !== asked)
    asked.wait?.got(null)
    asked.wait = null
  }

  /** Gives each ask that waits what is here, and has the rest read. */
  private serve(): void {
    if (this.over !== null) return
    this.tidy()
    // The newest first: it is where the player is.
    for (const asked of this.asks.toReversed()) {
      if (asked.wait === null || this.hasEnough()) continue
      const some = this.along(asked.at, Math.min(asked.to, asked.at + asked.most))
      if (some === null) {
        this.want(asked)
        continue
      }
      const { wait } = asked
      asked.wait = null
      this.gave(asked.at, some.length)
      asked.at += some.length
      // Given whole, it holds no read from the others.
      if (asked.at >= asked.to) this.leave(asked)
      wait.got(some)
    }
  }

  /** The bytes held from `at` on without a gap, up to but not with `to`; null for none. One block's
   *  are the film's own, more are a copy. */
  private along(at: number, to: number): Uint8Array | null {
    const parts: Uint8Array[] = []
    let from = at
    while (from < to) {
      const some = this.here(from)?.subarray(0, to - from)
      if (some === undefined) break
      parts.push(some)
      from += some.length
    }
    const [first] = parts
    if (first === undefined || parts.length === 1) return first ?? null
    const all = new Uint8Array(from - at)
    let put = 0
    for (const part of parts) {
      all.set(part, put)
      put += part.length
    }
    return all
  }

  /** The bytes held from `at` to the end of its block, or to where a read has it. */
  private here(at: number): Uint8Array | undefined {
    const index = blockOf(at)
    const block = this.shelf.take(index)
    if (block !== null) return at % BLOCK < block.length ? block.subarray(at % BLOCK) : undefined
    const read = this.reads.find((each) => blockOf(each.at) === index && at < each.at)
    return read?.block.subarray(at % BLOCK, read.at - index * BLOCK)
  }

  private gave(from: number, bytes: number): void {
    const before = this.run
    this.given += bytes
    const goes = before !== null && from >= before.start && from <= before.front + BLOCK
    const run = goes ? before : { start: from, front: from, at: this.now?.at ?? 0 }
    this.run = { ...run, front: Math.max(run.front, from + bytes) }
  }

  private hasEnough(): boolean {
    const { now, stamp, held } = this
    const [size, at] = [stamp?.size ?? 0, this.clock()]
    const run = now === null || this.run === null ? null : withHeld(this.run, now, size)
    this.run = run ?? this.run
    if (now === null || run === null || !enough(run, now, size, held !== null)) this.held = null
    else if (held !== null && thin(now, size, at - held)) {
      this.run = { start: run.front, front: run.front, at: now.at }
      this.held = null
    } else this.held ??= at
    return this.held !== null
  }

  private nears(read: Read, at: number): boolean {
    if (at < read.from || (read.to !== null && at >= read.to)) return false
    return at <= read.at + Math.max(BLOCK, read.reading?.reach() ?? 0)
  }

  /** Has the bytes at `asked` read: by the read that brings them soon, or by one of its own. */
  private want(asked: Asked): void {
    if (this.stamp === null) return
    const read = this.reads.find((each) => this.nears(each, asked.at))
    if (read !== undefined) {
      read.by = Math.max(read.by, asked.number)
      if (read.reading === null) this.go(read)
      else read.reading.took(read.at)
      return
    }
    if (this.reads.length >= READS) {
      const [oldest] = this.reads.toSorted((one, other) => one.by - other.by)
      const idle = this.reads.find((each) => !this.wanted(each)) ?? oldest
      if (idle === undefined || (this.wanted(idle) && idle.by > asked.number)) return
      this.drop(idle)
    }
    this.begin(blockOf(asked.at) * BLOCK, asked.number)
  }

  private wanted(read: Read): boolean {
    return this.asks.some(({ at }) => this.nears(read, at))
  }

  /** The player is on its way through the film: a read nobody wants beside another ends at once. */
  private tidy(): void {
    if ((this.now?.of ?? 0) <= 0 || this.reads.length < READS) return
    for (const read of this.reads.filter((each) => !this.wanted(each))) this.drop(read)
  }

  private drop(read: Read): void {
    this.reads = this.reads.filter((each) => each !== read)
    read.reading?.close()
    read.reading = null
  }

  private begin(from: number, by: number, first?: number): void {
    const next = this.shelf.after(blockOf(from))
    const ends = this.reads.map((each) => each.from).filter((each) => each > from)
    if (next !== null) ends.push(next * BLOCK)
    const read: Read = {
      from,
      at: from,
      to: ends.length === 0 ? null : Math.min(...ends),
      block: new Uint8Array(BLOCK),
      reading: null,
      by,
      barren: 0,
    }
    this.reads.push(read)
    this.go(read, first)
  }

  private go(read: Read, first?: number): void {
    const from = read.at
    let live = true
    const mine = (run: () => void): void => {
      if (live && this.over === null && this.reads.includes(read)) run()
    }
    const reading = this.parts.read(
      {
        from,
        ...(read.to === null ? {} : { to: read.to }),
        ...(first === undefined ? {} : { first }),
      },
      {
        opened: (stamp) => mine(() => this.opened(stamp)),
        bytes: (bytes) => mine(() => this.came(read, bytes)),
        ended: (why) =>
          mine(() => {
            live = false
            read.barren = read.at > from ? 0 : read.barren + 1
            read.reading = null
            this.ended(read, why)
          }),
      },
    )
    if (live) read.reading = reading
  }

  private opened(stamp: Stamp): void {
    const before = this.stamp
    if (before !== null && (before.size !== stamp.size || before.modified !== stamp.modified))
      return this.another()
    this.stamp = stamp
    this.open.ok(stamp)
    return this.serve()
  }

  private another(): void {
    this.end(new Error('the file changed'))
    this.parts.changed()
  }

  private came(read: Read, bytes: Uint8Array): void {
    let rest = bytes
    while (rest.length > 0) {
      const inside = read.at % BLOCK
      const some = rest.subarray(0, BLOCK - inside)
      read.block.set(some, inside)
      read.at += some.length
      rest = rest.subarray(some.length)
      if (read.at % BLOCK !== 0) continue
      this.shelf.put(blockOf(read.at) - 1, read.block)
      read.block = new Uint8Array(BLOCK)
    }
    this.serve()
  }

  private ended(read: Read, why: ReadEnd): void {
    if ('changed' in why) return this.another()
    if ('cut' in why && read.barren < BARREN) {
      // Before the file is known nobody can ask: it is what the film waits for.
      return this.stamp === null ? this.go(read) : this.serve()
    }
    const last = read.at % BLOCK
    if ('whole' in why && last > 0) this.shelf.put(blockOf(read.at), read.block.slice(0, last))
    this.drop(read)
    if ('whole' in why) return this.serve()
    const error = new Error('note' in why ? why.note : 'the connection does not hold')
    this.open.no(error)
    return this.refuse(error)
  }
}
