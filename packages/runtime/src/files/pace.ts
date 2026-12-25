/**
 * How much of the files read over one connection may be on its way at once (TERM-174). Too little,
 * and a long link stands idle between one part and the next; too much, and the rest waits in the
 * network, where a chat's answer stands behind it however soon it was sent. So the window is what
 * the link carries in a round trip and a little more: the rate the bytes come at, times the round
 * trip and a slack, and one frame beside. Every read of the connection has its share of it, and a
 * new connection starts a pace of its own.
 *
 * The rate is the best of the last samples, each a round trip long, of those in which the link set
 * the pace and not the player. The round trip is asked of the other end while nothing of ours is on
 * its way, so that no queue of ours is in it: with the first read, and again once ten seconds went
 * by or what was let go comes later than it should (another network, another download in the link).
 * While bytes flow, none is let go for it until those on their way are here. That costs a round trip
 * in ten seconds; the least of the trips seen as bytes flow would drift up with the queue instead.
 *
 * It fills a link that holds less than `MOST` in a round trip: 200 Mbit/s up to 40 ms, 100 up to 80,
 * 20 up to 400. On a longer one the window stands at `MOST`: 28 Mbit/s at 300 ms, more than a heavy
 * film takes.
 */

/** The window before anything is known: what every channel starts with (localixd
 *  `docs/channels.md`, "Credit"). */
export const FIRST = 262_144
/** Two frames: with less, one is not on its way while the other is taken. */
const LEAST = 32 * 1024
/** The most on its way, and so in the relay's hands and the page's. */
export const MOST = 1024 * 1024
/** The most one frame of the link carries: what comes is late by one, and what is let go too. */
export const FRAME = 16 * 1024

/** What stands in the link's queue beside a round trip's bytes, ms, on a short link; on a long one
 *  a third of the trip, whose own changes are as much larger. */
const SLACK_MS = 60
/** The shortest sample of the rate, ms: a shorter one catches a burst. */
const SAMPLE_MS = 50
const SAMPLES = 4
/** When the round trip is asked again, ms; and the soonest, where it came out longer than before or
 *  what is let go comes late. */
const AGAIN_MS = 10_000
const SOON_MS = 1_000
/** What a trip or a wait must be longer by to say that the link changed. */
const LONGER = 1.25

/** What a read of the connection gives the pace. */
export interface Paced {
  /** Called as more may be let on its way than before. */
  readonly more: () => void
  /** Asks the other end something it answers at once. */
  readonly ask: () => Promise<unknown>
  /** The most bytes that come at once, a frame of a stream or a whole slice: what is let go is late
   *  by one. */
  readonly step: () => number
  /** The answer to `ask` may wait for the computer's disk, asleep before a first read: the trip is
   *  asked again soon after the first time. */
  readonly doubtful?: true
}

/** One read's part in what is on its way. */
export interface Flow {
  /** How many of its bytes may be on their way, or here and not taken yet. */
  readonly window: () => number
  /** So many more are let on their way. Told before they are. */
  readonly went: (bytes: number) => void
  readonly came: (bytes: number) => void
  /** So many of those let go never come: the file ends before them. */
  readonly missed: (bytes: number) => void
  readonly leave: () => void
}

interface One {
  readonly of: Paced
  /** Let go and not here yet. */
  out: number
  went: number
  here: number
  /** From which byte on each part was let go, and when, until its first byte is here. */
  letGo: { readonly from: number; readonly at: number }[]
}

export class Pace {
  private readonly ones = new Set<One>()
  private window = FIRST
  /** The round trip, ms, and when it was measured. */
  private trip: number | null = null
  private measured = 0
  private again = AGAIN_MS
  private asked = false
  /** Nothing is let go until what is on its way is here, for the trip to be asked. */
  private drains = false
  private rates: number[] = []
  /** The sample under way: since when, what came of it, the quickest answer to what was let go, and
   *  whether the link ever stood half empty. */
  private since: number | null = null
  private got = 0
  private quickest = Infinity
  private thin = false
  private last = 0

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** The whole window, that of every read together. */
  get width(): number {
    return this.window
  }

  join(of: Paced): Flow {
    const one: One = { of, out: 0, went: 0, here: 0, letGo: [] }
    this.ones.add(one)
    // A read that begins, a player's jump, waits for no measuring: that is done after it.
    this.drains = false
    return {
      window: () => this.shareOf(one),
      went: (bytes) => this.went(one, bytes),
      came: (bytes) => this.came(one, bytes),
      missed: (bytes) => {
        one.out = Math.max(0, one.out - bytes)
        this.drained()
      },
      leave: () => {
        this.ones.delete(one)
        this.drained()
        this.more()
      },
    }
  }

  /** The window's part for `one`: as much as for each other read with bytes on their way, and no
   *  more than those leave of it. */
  private shareOf(one: One): number {
    if (this.drains) return 0
    const others = [...this.ones].filter((each) => each !== one && each.out > 0)
    const left = others.reduce((room, { out }) => room - out, this.window)
    return Math.max(FRAME, Math.floor(Math.min(left, this.window / (others.length + 1))))
  }

  private went(one: One, bytes: number): void {
    const now = this.now()
    if (!this.asked && this.out() === 0 && this.due(now)) this.ask(one, now)
    one.letGo.push({ from: one.went, at: now })
    one.went += bytes
    one.out += bytes
  }

  private came(one: One, bytes: number): void {
    const now = this.now()
    // A frame come with others of its record says nothing of what was on its way before it.
    if (now > this.last && this.out() < this.window / 2) this.thin = true
    this.last = now
    one.here += bytes
    one.out = Math.max(0, one.out - bytes)
    const answered = one.letGo.filter(({ from }) => from < one.here)
    for (const { at } of answered) this.quickest = Math.min(this.quickest, now - at)
    one.letGo = one.letGo.slice(answered.length)
    this.sampled(bytes, now)
    this.drained()
  }

  /** Bytes came: once a sample is whole, the window is what it says. */
  private sampled(bytes: number, now: number): void {
    const { since, trip } = this
    if (trip === null || since === null) return this.start(now)
    this.got += bytes
    const took = now - since
    if (took < Math.max(trip, SAMPLE_MS)) return
    const rate = this.got / took
    if (!this.thin || rate > Math.max(0, ...this.rates))
      this.rates = [...this.rates.slice(1 - SAMPLES), rate]
    const best = Math.max(0, ...this.rates)
    if (best > 0) {
      const slack = Math.max(SLACK_MS, trip / 3)
      const step = Math.max(FRAME, ...[...this.ones].map(({ of }) => of.step()))
      this.window = Math.min(MOST, Math.max(LEAST, best * (trip + slack) + step))
      const late = this.quickest > LONGER * (trip + slack + (2 * step) / best)
      if (late) this.again = Math.max(SOON_MS, 10 * trip)
    }
    if (this.due(now)) this.drains = true
    this.start(now)
  }

  private start(now: number): void {
    this.since = now
    this.got = 0
    this.quickest = Infinity
    this.thin = false
  }

  private due(now: number): boolean {
    return this.trip === null || now - this.measured >= this.again
  }

  /** Asks the round trip. What is let go now goes behind the question, and comes behind its answer. */
  private ask({ of }: One, at: number): void {
    this.asked = true
    of.ask().then(
      () => {
        const now = this.now()
        const [before, trip] = [this.trip, now - at]
        this.asked = false
        this.trip = trip
        this.measured = now
        // One that came out longer may have met somebody else's bytes: it is asked again soon.
        const longer = before !== null && trip > before * LONGER
        const doubted = before === null && of.doubtful === true
        this.again = longer || doubted ? Math.max(SOON_MS, 10 * trip) : AGAIN_MS
        this.since = null
      },
      () => {
        this.asked = false
      },
    )
  }

  private out(): number {
    let all = 0
    for (const { out } of this.ones) all += out
    return all
  }

  /** What was on its way is here: more goes, the round trip asked before it. */
  private drained(): void {
    if (!this.drains || this.out() > 0) return
    this.drains = false
    this.more()
  }

  private more(): void {
    for (const { of } of this.ones) of.more()
  }
}
