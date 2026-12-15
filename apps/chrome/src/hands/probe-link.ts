/**
 * How a call reaches the probe in a tab and comes back. The probe (`probe/`, built for Chrome as
 * `hands/probe.js`) is put into the tab's isolated world: the page's scripts cannot see it or
 * call it, and Chrome shows no bar for it. First a small function gives that world `window.ipc.postMessage`, the way the probe posts its
 * replies, routed by id to the call that waits; then the probe's file. Each call is one
 * `executeScript` whose function calls `__dloop_call` and resolves with the reply. A document
 * that changed has a new isolated world with no probe: it is put in again and the call made once
 * more, since it reached no probe. A call whose document went away while it ran (no reply) may
 * have done its work: a read is made again, an act or keys never (`MUTATING`), as doing it twice
 * could do it twice; the agent is told its outcome is unknown. What the page told
 * (probe/told.ts) comes with the replies and is kept until drained.
 */
import type { Notice } from '@localix-code/hands'

/** The probe's file in the extension, as the build writes it (`vite.config.ts`). */
export const PROBE_FILE = 'hands/probe.js'

/** The key a call carries to be the extension's: the probe's own placeholder, which no page can
 *  reach in an isolated world. */
const CALL_KEY = '__CALL_KEY__'

/** The probe's one way in, on its world's `window` (probe/evaluate.ts). */
const PROBE_ENTRY = '__dloop_call'

/** What waits for the probe's replies by id, on the same `window`. */
const HELD = 'localixHands'

/** The probe's calls that change the page: never made twice when their outcome is unknown. */
const MUTATING: ReadonlySet<string> = new Set(['act', 'keys', 'settled'])

/** What a call that changes the page fails with when its page went away before it answered. */
export const unknownOutcome = (name: string): string =>
  `the page went on to another document while \`${name}\` ran, so whether it took effect is unknown; it is not done again: read the page before acting again`

/** How long a call waits for its reply. */
const CALL_MS = 20_000

/** How much longer the extension waits than the page does: a page held by a dialog of its own
 *  answers nothing, not even its own timer's end. */
const GRACE_MS = 2000

/** `work`, or `why` once `ms` passed with no end to it. */
export function bounded<T>(work: Promise<T>, ms: number, why: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(why)), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

/** What of `chrome.scripting` this needs, so a test hands its own. */
export interface Injector {
  /** `func` run in the tab's isolated world, top frame, with `args`; its value, awaited. */
  readonly run: <A extends readonly unknown[], R>(
    tab: number,
    func: (...args: A) => R,
    args: A,
  ) => Promise<Awaited<R> | undefined>
  /** The extension's `file` run in the tab's isolated world, top frame. */
  readonly file: (tab: number, file: string) => Promise<void>
}

/** Chrome's own. */
export const chromeInjector: Injector = {
  run: async (tab, func, args) => {
    const [first] = await chrome.scripting.executeScript({
      target: { tabId: tab },
      world: 'ISOLATED',
      func,
      args: [...args],
    })
    return first?.result as never
  },
  file: async (tab, file) => {
    await chrome.scripting.executeScript({
      target: { tabId: tab },
      world: 'ISOLATED',
      files: [file],
    })
  },
}

/** A reply as the probe posts it. */
interface Reply {
  readonly id?: string
  readonly ok?: unknown
  readonly err?: string
  readonly told?: readonly Notice[]
  /** No probe answered in this document: the call reached none, so nothing was done. */
  readonly gone?: true
  /** The document went away while the call ran: it may have reached the probe. */
  readonly lost?: true
}

/** Runs in the tab, before the probe: the post its replies go through, routed by id to what
 *  waits under `name` on the world's `window`. */
function hostReplies(name: string): void {
  if (Reflect.has(window, name)) return
  const waiting = new Map<string, (reply: unknown) => void>()
  Object.defineProperty(window, name, { value: waiting })
  Object.defineProperty(window, 'ipc', {
    value: {
      postMessage(body: string) {
        const reply = JSON.parse(body.slice(body.indexOf('\n') + 1)) as { id?: unknown }
        const id = typeof reply.id === 'string' ? reply.id : ''
        waiting.get(id)?.(reply)
        waiting.delete(id)
      },
    },
  })
}

/** One call as the tab's function takes it: the names it finds on `window`, the call, its bound. */
interface Call {
  readonly entry: string
  readonly held: string
  readonly key: string
  readonly id: string
  readonly name: string
  readonly args: unknown
  readonly ms: number
}

/** Runs in the tab: one call to the probe, resolved with its reply, or `gone` with no probe. */
function callProbe({ entry, held, key, id, name, args, ms }: Call): Promise<unknown> {
  const waiting: unknown = Reflect.get(window, held)
  const call: unknown = Reflect.get(window, entry)
  if (!(waiting instanceof Map) || typeof call !== 'function') {
    return Promise.resolve({ gone: true })
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id)
      resolve({ err: `the page did not answer \`${name}\` within ${ms / 1000} s` })
    }, ms)
    waiting.set(id, (reply: unknown) => {
      clearTimeout(timer)
      resolve(reply)
    })
    Reflect.apply(call, window, [key, id, 'w', name, args])
  })
}

const isReply = (value: unknown): value is Reply => typeof value === 'object' && value !== null

/** The calls to the probes of every tab the hands act in. */
export class ProbeLink {
  private next = 0
  private readonly notices = new Map<number, Notice[]>()

  constructor(
    private readonly injector: Injector = chromeInjector,
    private readonly callMs: number = CALL_MS,
  ) {}

  /** The probe's answer to `name` in tab `tab`, or an `Error` that says why there is none. */
  async call(tab: number, name: string, args: unknown): Promise<unknown> {
    let reply = await this.once(tab, name, args)
    if (reply.lost === true && MUTATING.has(name)) throw new Error(unknownOutcome(name))
    if (reply.gone === true || reply.lost === true) {
      await this.install(tab)
      reply = await this.once(tab, name, args)
    }
    if (reply.lost === true && MUTATING.has(name)) throw new Error(unknownOutcome(name))
    if (reply.gone === true || reply.lost === true)
      throw new Error('the page has no probe: it went on to another document')
    if (reply.told !== undefined && reply.told.length > 0) {
      this.notices.set(tab, [...(this.notices.get(tab) ?? []), ...reply.told])
    }
    if (typeof reply.err === 'string') throw new Error(reply.err)
    return reply.ok ?? null
  }

  /** What tab `tab`'s pages told since it was last asked. */
  told(tab: number): readonly Notice[] {
    const told = this.notices.get(tab) ?? []
    this.notices.delete(tab)
    return told
  }

  /** Tab `tab` closed: nothing kept for it. */
  forget(tab: number): void {
    this.notices.delete(tab)
  }

  private async once(tab: number, name: string, args: unknown): Promise<Reply> {
    const id = String(++this.next)
    try {
      const reply = await bounded(
        this.injector.run(tab, callProbe, [
          { entry: PROBE_ENTRY, held: HELD, key: CALL_KEY, id, name, args, ms: this.callMs },
        ]),
        this.callMs + GRACE_MS,
        `the page did not answer \`${name}\`: a dialog of its own may hold it, which is the person's to answer`,
      )
      // A document that unloaded during the call leaves no value: the call may have reached the
      // probe and done its work before it went.
      return isReply(reply) ? reply : { lost: true }
    } catch (error) {
      throw error instanceof Error && error.message.startsWith('the page did not answer')
        ? error
        : cannot(error)
    }
  }

  private async install(tab: number): Promise<void> {
    try {
      await this.injector.run(tab, hostReplies, [HELD])
      await this.injector.file(tab, PROBE_FILE)
    } catch (error) {
      throw cannot(error)
    }
  }
}

/** Chrome refused to run in the tab (its own pages, the web store, a page not loaded yet). */
const cannot = (error: unknown): Error =>
  new Error(
    `this page cannot be acted in: ${error instanceof Error ? error.message : String(error)}`,
  )
