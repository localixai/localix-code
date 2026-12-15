/**
 * A Chrome tab as `interact` drives it (`PagePort`): each act through the probe in the tab
 * (`probe-link.ts`), the page's settling after it, and the load it started followed by Chrome's
 * own events (`tab-load.ts`); an address, back and reload by Chrome's tabs API; a wait for text
 * by the probe's own `wait`, again in the next document when the page moved on.
 */
import type { ProbeLink } from './probe-link.ts'
import type { PagePort } from '@localix-code/hands'
import {
  readNavigating,
  readPageText,
  readPressed,
  readSnapshot,
  readWaited,
} from '@localix-code/hands'
import { followed, settledLoad, START_MS } from './tab-load.ts'

const moved = (done: boolean) => {
  if (!done) throw new Error('the page is still loading')
}

/** Tab `tab` as a page port. */
export function chromePage(tab: number, link: ProbeLink): PagePort {
  /** A probe call that moves the page, then its settling and the load it started. */
  const moving = async (name: string, args: unknown): Promise<unknown> => {
    const value = await link.call(tab, name, args)
    const settled = await link.call(tab, 'settle', args).then(readNavigating, () => true)
    await settledLoad(tab, settled)
    return value
  }
  return {
    goto: async (url) =>
      moved(await followed(tab, () => chrome.tabs.update(tab, { url }), START_MS)),
    snapshot: async () => readSnapshot(await link.call(tab, 'snapshot', null)),
    act: async (act) => {
      await moving('act', act)
    },
    toolbar: async (control) => {
      const go = control === 'back' ? () => chrome.tabs.goBack(tab) : () => chrome.tabs.reload(tab)
      moved(await followed(tab, go, START_MS))
    },
    keys: async (keys, delay) => readPressed(await moving('keys', { keys, delay })),
    // The probe's own wait; a page gone on to another document meanwhile is asked again there.
    waitFor: async (text, most) => readWaited(await link.call(tab, 'wait', { text, most })),
    read: async (offset, limit) => readPageText(await link.call(tab, 'read', { offset, limit })),
    told: () => link.told(tab),
  }
}
