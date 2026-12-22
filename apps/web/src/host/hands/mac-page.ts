/**
 * One of the window's own pages as `interact` drives it (`PagePort`, TERM-136): each read and act
 * through the probe in the page (`PageProbes`, the shell's), an act answered once the page is quiet,
 * what it asked its own site for has come and is drawn, and the load it started is followed by the
 * page's own state (`page-load.ts`); an address, Back and
 * Reload by the window's pages (`WebPages.go`), the load they start followed; a wait for text by
 * the probe's own `wait`, again in the next document when the page moved on. Once an act is done it
 * is told as done: a page that goes away meanwhile, and the person's stop, are told by what is asked
 * of the page next, and after a stop nothing more is done in it.
 */
import type { PagePort } from '@localix-code/hands'
import {
  ANSWER_ROUNDS,
  readActed,
  readPageText,
  readPressed,
  readSettled,
  readSnapshot,
  readSought,
  readStand,
  readWaited,
} from '@localix-code/hands'
import type { PageState, WebPages } from '@localix-code/ui'

import type { PageProbes } from '../platform/port.ts'
import { untilStopped } from './page-calls.ts'
import { followLoad } from './page-load.ts'

/** A wait's own bound, past which its call is ended by the link. */
const WAIT_GRACE_MS = 5000

/** How long a look for a text through a page may take: the probe's own bound, and a little. */
const SEEK_MS = 20_000

/** The state a load ended in, as a call's end: an error when the page is still loading or failed. */
function loadedAs(state: PageState | null): void {
  if (state === null) throw new Error('the page is still loading')
  if (state.failed !== null) throw new Error(`the page did not load: ${state.failed}`)
}

/** Page `id` as a page port, until `stop`, the person's, whose reason is what the agent is told. */
export function macPage(
  id: string,
  probes: PageProbes,
  pages: WebPages,
  stop: AbortSignal,
): PagePort {
  /** The epoch of the page as it was last read, which a part `within` it is read by. */
  let read = ''
  const call = async (name: string, args: unknown, ms?: number): Promise<unknown> => {
    stop.throwIfAborted()
    return untilStopped(probes.call(id, name, args, ms), stop)
  }
  const follow = (start: () => void) => followLoad(pages, id, start, { stop })
  /** What follows an act: the page's settling, the answers it asked its site for (the shell hears
   *  them, `hands.rs`, `ANSWERS`) and the load it started. Fails once the page is gone or the
   *  person stopped it. */
  const after = async (args: unknown): Promise<void> => {
    const settle = () =>
      call('settle', args).then(
        (settled) => readSettled(settled).navigating,
        () => {
          stop.throwIfAborted()
          return true
        },
      )
    let navigating = await settle()
    for (let round = 0; round < ANSWER_ROUNDS && !navigating; round++) {
      const answers = await call('answers', null)
      if (answers !== 'came' && answers !== 'gone') break
      navigating = answers === 'gone' || (await settle())
    }
    if (navigating) await follow(() => undefined)
  }
  /** A probe call that may move the page, and what follows it. The act is done by then: whatever
   *  ends the wait, saying that the act failed would have the agent press again. */
  const moving = async (name: string, args: unknown): Promise<unknown> => {
    const value = await call(name, args)
    await after(args).catch(() => undefined)
    return value
  }
  return {
    goto: async (url) => loadedAs(await follow(() => pages.go(id, { url }))),
    snapshot: async (ask) => {
      const args = ask?.within === undefined ? (ask ?? null) : { ...ask, epoch: read }
      const seen = readSnapshot(await call('snapshot', args))
      read = seen.epoch
      return seen
    },
    act: async (act) => readActed(await moving('act', act)),
    toolbar: async (control) => {
      stop.throwIfAborted()
      // Pressed by now: only a stop ends the follow so.
      const state = await follow(() => pages.go(id, control)).catch(() => undefined)
      if (state !== undefined) loadedAs(state)
    },
    scroll: async (ask) => readStand(await call('scroll', ask)),
    seek: async (ask) => readSought(await call('seek', ask, SEEK_MS)),
    type: async (text) => {
      await moving('act', { op: 'insert', value: text })
    },
    keys: async (keys, delay) => readPressed(await moving('keys', { keys, delay })),
    waitFor: async (text, most) =>
      readWaited(await call('wait', { text, most }, most + WAIT_GRACE_MS)),
    read: async (offset, limit) => readPageText(await call('read', { offset, limit })),
    told: () => probes.told(id),
  }
}
