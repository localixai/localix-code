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
import type { Notice, ProbeOutcome } from '@localix-code/hands'
import { Notices, probeAnswer } from '@localix-code/hands'

import { PROBE_FILE } from './probe-file.ts'

/** The key a call carries to be the extension's: the probe's own placeholder, which no page can
 *  reach in an isolated world. */
const CALL_KEY = '__CALL_KEY__'

/** The probe's one way in, on its world's `window` (probe/evaluate.ts). */
const PROBE_ENTRY = '__dloop_call'

/** What waits for the probe's replies by id, on the same `window`. */
const HELD = 'localixHands'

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

/** A window of a tab: its page's own, or the one of a frame in it, by Chrome's id. */
export interface Where {
  readonly tab: number
  /** 0, or none, for the page itself. */
  readonly frame?: number
}

/** What of `chrome.scripting` this needs, so a test hands its own. */
export interface Injector {
  /** `func` run in the window's isolated world with `args`; its value, awaited. */
  readonly run: <A extends readonly unknown[], R>(
    where: Where,
    func: (...args: A) => R,
    args: A,
  ) => Promise<Awaited<R> | undefined>
  /** The extension's `file` run in the window's isolated world. */
  readonly file: (where: Where, file: string) => Promise<void>
}

const targetOf = ({ tab, frame = 0 }: Where) =>
  frame === 0 ? { tabId: tab } : { tabId: tab, frameIds: [frame] }

/** Chrome's own. */
export const chromeInjector: Injector = {
  run: async (where, func, args) => {
    const [first] = await chrome.scripting.executeScript({
      target: targetOf(where),
      world: 'ISOLATED',
      func,
      args: [...args],
    })
    return first?.result as never
  },
  file: async (where, file) => {
    await chrome.scripting.executeScript({
      target: targetOf(where),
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
 *  waits under `name` on the world's `window`; and Chrome's own way into the closed trees of a
 *  page's components, which the probe reads through (`probe/seen.ts`). */
function hostReplies(name: string): void {
  if (Reflect.has(window, name)) return
  const waiting = new Map<string, (reply: unknown) => void>()
  Object.defineProperty(window, name, { value: waiting })
  Object.defineProperty(window, '__dloop_shadows', {
    value: (e: HTMLElement) => chrome.dom.openOrClosedShadowRoot(e) ?? null,
  })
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

/** Runs in the tab: its history a step back or on; false when it has no page there. */
function stepped(by: number): boolean {
  const { navigation } = window
  const can = by < 0 ? navigation.canGoBack || history.length > 1 : navigation.canGoForward
  if (can || by > 0) history.go(by)
  return can
}

const isReply = (value: unknown): value is Reply => typeof value === 'object' && value !== null

/** The calls to the probes of every tab the hands act in. */
export class ProbeLink {
  private next = 0
  private readonly notices = new Notices<number>()

  constructor(
    private readonly injector: Injector = chromeInjector,
    private readonly callMs: number = CALL_MS,
  ) {}

  /** The probe's answer to `name` in tab `tab`, or in a frame of it, or an `Error` that says why
   *  there is none: the hands' one policy (`probeAnswer`), the probe put in again before a second
   *  try. */
  call(tab: number, name: string, args: unknown, frame = 0): Promise<unknown> {
    const where = { tab, frame }
    return probeAnswer(
      name,
      { once: () => this.once(where, name, args), again: () => this.install(where) },
      (told) => this.notices.keep(tab, told),
    )
  }

  /** The page's own history a step back or on: Chrome's Back passes over pages nobody touched,
   *  which the ones an agent opened are. Refused when there is no such page. */
  async history(tab: number, by: -1 | 1): Promise<void> {
    if ((await this.injector.run({ tab }, stepped, [by])) !== true)
      throw new Error(`there is no page to go ${by < 0 ? 'back' : 'forward'} to`)
  }

  /** What tab `tab`'s pages told since it was last asked. */
  told(tab: number): readonly Notice[] {
    return this.notices.drain(tab)
  }

  /** Tab `tab` closed: nothing kept for it. */
  forget(tab: number): void {
    this.notices.forget(tab)
  }

  private async once(where: Where, name: string, args: unknown): Promise<ProbeOutcome> {
    const id = String(++this.next)
    try {
      const reply = await bounded(
        this.injector.run(where, callProbe, [
          { entry: PROBE_ENTRY, held: HELD, key: CALL_KEY, id, name, args, ms: this.callMs },
        ]),
        this.callMs + GRACE_MS,
        `the page did not answer \`${name}\`: a dialog of its own may hold it, which is the person's to answer`,
      )
      // A document that unloaded during the call leaves no value: the call may have reached the
      // probe and done its work before it went.
      if (!isReply(reply) || reply.lost === true) return { lost: true }
      if (reply.gone === true) return { gone: true }
      return { reply }
    } catch (error) {
      throw error instanceof Error && error.message.startsWith('the page did not answer')
        ? error
        : cannot(error)
    }
  }

  private async install(where: Where): Promise<void> {
    try {
      await this.injector.run(where, hostReplies, [HELD])
      await this.injector.file(where, PROBE_FILE)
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
