/**
 * One of the window's own pages as `interact` drives it (`PagePort`, TERM-136): each read and act
 * through the probe in the page (`PageProbes`, the shell's), the page's settling after an act and
 * the load it started followed by the page's own state (`page-load.ts`); an address, Back and
 * Reload by the window's pages (`WebPages.go`), the load they start followed; a wait for text by
 * the probe's own `wait`, again in the next document when the page moved on.
 */
import type { PagePort } from '@localix-code/hands'
import {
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

/** Page `id` as a page port. */
export function macPage(id: string, probes: PageProbes, pages: WebPages): PagePort {
  /** The epoch of the page as it was last read, which a part `within` it is read by. */
  let read = ''
  /** A probe call that may move the page, then its settling and the load it started. */
  const moving = async (name: string, args: unknown): Promise<unknown> => {
    const value = await probes.call(id, name, args)
    const navigating = await probes.call(id, 'settle', args).then(
      (settled) => readSettled(settled).navigating,
      () => true,
    )
    if (navigating) await followLoad(pages, id, () => undefined)
    return value
  }
  return {
    goto: async (url) => loadedAs(await followLoad(pages, id, () => pages.go(id, { url }))),
    snapshot: async (ask) => {
      const args = ask?.within === undefined ? (ask ?? null) : { ...ask, epoch: read }
      const seen = readSnapshot(await probes.call(id, 'snapshot', args))
      read = seen.epoch
      return seen
    },
    act: async (act) => readActed(await moving('act', act)),
    toolbar: async (control) => loadedAs(await followLoad(pages, id, () => pages.go(id, control))),
    scroll: async (ask) => readStand(await probes.call(id, 'scroll', ask)),
    seek: async (ask) => readSought(await probes.call(id, 'seek', ask, SEEK_MS)),
    type: async (text) => {
      await moving('act', { op: 'insert', value: text })
    },
    keys: async (keys, delay) => readPressed(await moving('keys', { keys, delay })),
    waitFor: async (text, most) =>
      readWaited(await probes.call(id, 'wait', { text, most }, most + WAIT_GRACE_MS)),
    read: async (offset, limit) => readPageText(await probes.call(id, 'read', { offset, limit })),
    told: () => probes.told(id),
  }
}
