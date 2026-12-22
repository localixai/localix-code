/**
 * The page enrolls in its account's log (TERM-118, the plan's 3.4; the relay's `docs/RELAY.md`,
 * "Enrollment"): its log caught up first, a socket to `/v1/enroll` admitted by its key, the
 * newcomer machine (`trust/newcomer.ts`) fed the relay's frames and one timer for its next due
 * moment, the code shown to the person with the moment it is good until, and on `done` the log
 * read again: the page has joined only once the log it checked holds its own two keys. The
 * machine writes the entry before it says `done`, so one read is enough; nothing asks on a period.
 * The request is kept beside the device's keys while it is under way (`requests.ts`): a reload or
 * a socket that drops asks again with the identical `req` on a new socket, and the request goes
 * on where the relay holds it. Closing a socket cancels nothing; the person giving up (`signal`)
 * cancels it with `user`. The kept request is deleted when the request ends.
 */
import type { Crypto } from '../crypto/port.ts'
import { Conflict } from '../trust/log.ts'
import type { Log } from '../trust/log.ts'
import type { Enrolled } from '../core/device.ts'
import type { Frame } from '../trust/frames.ts'
import { readFrame, writeFrame } from '../trust/frames.ts'
import type { Accepted, Out } from '../trust/newcomer.ts'
import { Newcomer, WHOLE_MS } from '../trust/newcomer.ts'
import { syncLog } from './log-sync.ts'
import type { Frames, Heard, Reach } from './relay.ts'
import { admitted } from './admit.ts'
import type { KeptRequest, Requests } from './requests.ts'
import { keptRequests } from './requests.ts'
import type { DeviceKeys, Scope } from './store.ts'
import { deviceKeys } from './store.ts'

/** What a device is, as the account's log records it (the relay's `PLATFORMS`). */
export type DevicePlatform = 'macos' | 'linux' | 'windows' | 'ios' | 'android' | 'browser'

export interface EnrollAsk {
  readonly reach: Reach
  readonly scope: Scope
  readonly name: string
  /** What the device is; a page in a browser where its host says nothing. An app says its
   *  system, so the machine that lets it in reads "(android)", not "(browser)". */
  readonly platform?: DevicePlatform
  /** The request is going out: this device is not in the log yet, and a device of the account is
   *  asked now. Not called for a device the log already holds. */
  readonly asking?: () => void
  /** The code to show the person, to type on the machine. */
  readonly show: (code: number) => void
  /** The moment (epoch ms) the request, and so its code, is good until, each time it is told. */
  readonly until?: (at: number) => void
  /** Ended `limited`: the moment (epoch ms) a request is taken again. */
  readonly retryAt?: (at: number) => void
  /** The person gave up: the request is cancelled at whatever step it stands. */
  readonly signal?: AbortSignal
  /** Where the request is kept while under way: the page's IndexedDB unless given. */
  readonly requests?: Requests
}

const holds = (log: Log, sign: Uint8Array, noise: Uint8Array) =>
  [...(log.state?.devices.values() ?? [])].some(
    ({ record }) => record.sign.join() === sign.join() && record.noise.join() === noise.join(),
  )

/** The clock's word: the newcomer's due moment passed before a frame came. */
const DUE = Symbol('due')
/** The person's word: they gave up. */
const GAVE_UP = Symbol('gave up')

type Next = Heard | null | typeof DUE | typeof GAVE_UP

/** The next frame from `pending` (reused across timer wakes so no waiter is orphaned), `DUE`
 *  once `at` (ms on the page's clock) passes, or `GAVE_UP` once the person gives up. */
function nextOrDue(
  pending: Promise<Heard | null>,
  at: number | null,
  signal?: AbortSignal,
): Promise<Next> {
  const waits: Promise<Next>[] = [pending]
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  if (signal !== undefined) {
    if (signal.aborted) return Promise.resolve(GAVE_UP)
    waits.push(
      new Promise<typeof GAVE_UP>((done) => {
        onAbort = () => done(GAVE_UP)
        signal.addEventListener('abort', onAbort, { once: true })
      }),
    )
  }
  if (at !== null) {
    waits.push(
      new Promise<typeof DUE>((done) => {
        timer = setTimeout(() => done(DUE), Math.max(0, at - performance.now()))
      }),
    )
  }
  return Promise.race(waits).finally(() => {
    clearTimeout(timer)
    if (onAbort !== undefined) signal?.removeEventListener('abort', onAbort)
  })
}

/** What carrying out an out needs: the socket, and the page's own acts. */
interface Carry {
  readonly frames: Frames
  readonly show: (code: number) => void
  /** A moment of the newcomer's clock, told as the wall clock's. */
  readonly until: (at: number) => Promise<void>
  readonly keep: (accepted: Accepted) => Promise<void>
  readonly retryAt: (afterMs: number) => void
}

/** Each out carried out: how the enrolment ended, or null while it goes on. */
const CARRY: {
  readonly [K in Out['kind']]: (
    out: Extract<Out, { kind: K }>,
    to: Carry,
  ) => Promise<Enrolled | null> | Enrolled | null
} = {
  send: (out, to) => (to.frames.socket.send(writeFrame(out.frame)), null),
  // Written before anything after it goes: the reveal waits for the write.
  keep: async (out, to) => (await to.keep(out.accepted), null),
  until: async (out, to) => (await to.until(out.at), null),
  show: async (out, to) => {
    await to.until(out.until)
    to.show(out.code)
    return null
  },
  joined: () => 'joined',
  impostor: () => null,
  ended: (out, to) => {
    if (out.retryAfterMs !== undefined) to.retryAt(out.retryAfterMs)
    return out.reason
  },
}

async function carry(outs: readonly Out[], to: Carry): Promise<Enrolled | null> {
  for (const out of outs) {
    const run = CARRY[out.kind] as (
      out: Out,
      to: Carry,
    ) => Promise<Enrolled | null> | Enrolled | null
    const ended = await run(out, to)
    if (ended !== null) return ended
  }
  return null
}

/** Whether an out settles the enrolment. */
const SETTLES: Readonly<Record<Out['kind'], boolean>> = {
  send: false,
  keep: false,
  until: false,
  show: false,
  joined: true,
  impostor: false,
  ended: true,
}

/** One frame or due moment heard: the outs it gives, and the log as now checked. */
async function step(
  crypto: Crypto,
  ask: EnrollAsk,
  at: { readonly newcomer: Newcomer; readonly log: Log; readonly next: Next },
): Promise<{ outs: Out[]; log: Log } | Enrolled> {
  const { newcomer, next } = at
  if (next === DUE) return { outs: newcomer.due(performance.now()), log: at.log }
  if (next === GAVE_UP) return { outs: newcomer.cancel(), log: at.log }
  if (next === null) return closedEarly(crypto, ask, newcomer)
  // The enrolment's socket carries text alone.
  const read = typeof next === 'string' ? readFrame(next) : null
  if (!read) return 'closed'
  const outs = await newcomer.heard(performance.now(), read.frame, approverOf(at.log, read.frame))
  if (read.frame.step !== 'done') return { outs, log: at.log }
  // The machine wrote the entry before it said `done`: one read of the log settles it.
  const log = await syncLog(crypto, ask.reach, ask.scope)
  const all = [...outs, ...(log.state ? newcomer.logGrew(log.state) : [])]
  return all.some((out) => SETTLES[out.kind]) ? { outs: all, log } : 'not_in_log'
}

/**
 * The socket closed with no word from the newcomer's side: a `done` may have been lost after the
 * machine wrote the entry. One read of the log settles it: joined only if it holds the page.
 */
async function closedEarly(crypto: Crypto, ask: EnrollAsk, newcomer: Newcomer): Promise<Enrolled> {
  const log = await syncLog(crypto, ask.reach, ask.scope)
  const joined = log.state ? newcomer.logGrew(log.state).some((out) => SETTLES[out.kind]) : false
  return joined ? 'joined' : 'closed'
}

/**
 * The page enrols, one tab at a time per device: a second tab waits for the first and then finds
 * itself a member already, or asks in its turn. Web Locks hold this across the origin's tabs;
 * an engine without them fails rather than ask twice.
 */
export function enroll(crypto: Crypto, ask: EnrollAsk): Promise<Enrolled> {
  const locks = globalThis.navigator?.locks
  if (!locks)
    return Promise.reject(new Error('no Web Locks: one request per device cannot be held'))
  return locks.request(`localix-enroll ${JSON.stringify(ask.scope)}`, () =>
    enrollAlone(crypto, ask),
  )
}

/** A socket closed by the relay for a step out of turn: asking again on it would not go. */
const REFUSED_CLOSE = 4400
/** The ends that leave the request kept: the socket went, and the request goes on at the relay. */
const KEPT_ON: ReadonlySet<Enrolled | 'dropped'> = new Set(['closed', 'dropped'])
/** How many times a socket that dropped is opened again for one request, in one call. */
const REATTACH = 3

async function enrollAlone(crypto: Crypto, ask: EnrollAsk): Promise<Enrolled> {
  const keys = await deviceKeys(crypto, ask.scope)
  const log = await syncLog(crypto, ask.reach, ask.scope)
  if (!log.state) throw new Conflict('shorter')
  const requests = ask.requests ?? keptRequests
  if (holds(log, keys.signing.public, keys.agreement.public)) {
    await requests.forget(ask.scope)
    return 'joined'
  }
  ask.asking?.()
  const request = await keptOrNew(crypto, ask, requests, keys)
  for (let tries = 0; ; tries += 1) {
    const ended = await asked(crypto, ask, { keys, log, requests, request })
    // A socket that dropped leaves the request kept: asked again now, or by the next call.
    if (!KEPT_ON.has(ended)) await requests.forget(ask.scope)
    if (ended !== 'dropped') return ended
    if (tries + 1 >= REATTACH) return 'closed'
  }
}

/** The request kept for these keys, or a new one, written before its `req` goes out. */
async function keptOrNew(
  crypto: Crypto,
  ask: EnrollAsk,
  requests: Requests,
  keys: DeviceKeys,
): Promise<{ current: KeptRequest }> {
  const kept = await requests.read(ask.scope, keys.generation, Date.now())
  if (kept !== null) return { current: kept }
  const fresh: KeptRequest = {
    rid: globalThis.crypto.getRandomValues(new Uint8Array(16)),
    name: ask.name,
    ephemeral: await crypto.agreementKey(),
    generation: keys.generation,
    accepted: null,
    until: Date.now() + WHOLE_MS,
  }
  await requests.write(ask.scope, fresh)
  return { current: fresh }
}

interface Asking {
  readonly keys: DeviceKeys
  readonly log: Log
  readonly requests: Requests
  /** The kept request as now written. */
  readonly request: { current: KeptRequest }
}

/** The request's socket once admitted, or null where the person gave up before it was: nothing was
 *  asked on it, so this ends as their word and not as a relay out of reach. */
async function socketOf(crypto: Crypto, ask: EnrollAsk, keys: DeviceKeys): Promise<Frames | null> {
  const to = {
    path: '/v1/enroll',
    purpose: { purpose: 'enroll' },
    key: keys.signing,
  } as const
  try {
    return await admitted(crypto, ask.reach, to, ask.signal)
  } catch (error) {
    if (ask.signal?.aborted) return null
    throw error
  }
}

/** One socket's part of the request: how it ended, or `dropped` when the socket went with the
 *  request still under way and asking again may go on. */
async function asked(crypto: Crypto, ask: EnrollAsk, at: Asking): Promise<Enrolled | 'dropped'> {
  const { keys, requests, request } = at
  const frames = await socketOf(crypto, ask, keys)
  if (frames === null) return 'user'
  const kept = request.current
  const device = {
    key: keys.signing,
    noise: keys.agreement.public,
    name: kept.name,
    platform: ask.platform ?? 'browser',
  }
  const [newcomer, first] = await Newcomer.start(crypto, {
    now: performance.now(),
    rid: kept.rid,
    device,
    log: at.log.state?.log ?? '',
    ephemeral: kept.ephemeral,
    kept: kept.accepted,
  })
  const write = async (change: Partial<KeptRequest>) => {
    request.current = { ...request.current, ...change }
    await requests.write(ask.scope, request.current)
  }
  const to: Carry = {
    frames,
    show: ask.show,
    until: async (moment) => {
      const wall = Date.now() + (moment - performance.now())
      ask.until?.(wall)
      await write({ until: wall })
    },
    keep: (accepted) => write({ accepted }),
    retryAt: (afterMs) => ask.retryAt?.(Date.now() + afterMs),
  }
  let outs: Out[] = [first]
  let log = at.log
  let pending: Promise<Heard | null> | null = null
  try {
    for (;;) {
      const ended = await carry(outs, to)
      if (ended !== null) return ended
      pending ??= frames.next()
      const next = await nextOrDue(pending, newcomer.nextDue, ask.signal)
      if (next !== DUE && next !== GAVE_UP) pending = null
      const stepped = await step(crypto, ask, { newcomer, log, next })
      if (stepped === 'closed' && frames.closed() !== REFUSED_CLOSE) return 'dropped'
      if (typeof stepped === 'string') return stepped
      ;({ outs, log } = stepped)
    }
  } finally {
    if (frames.closed() === null) frames.socket.close(1000)
  }
}

/** The signing key the checked log holds for an `acc`'s signer. */
function approverOf(log: Log, frame: Frame): Uint8Array | null {
  return frame.step === 'acc' ? (log.state?.devices.get(frame.signer)?.record.sign ?? null) : null
}
