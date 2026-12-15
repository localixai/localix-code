/**
 * A Chrome tab as `interact` drives it (`PagePort`): each act through the probe in the tab
 * (`probe-link.ts`), the page's settling after it, and the load it started followed by Chrome's
 * own events (`tab-load.ts`); an address, back and reload by Chrome's tabs API; a wait for text
 * run in the page itself, again in the next document when the page moved on.
 */
import type { Injector, ProbeLink } from './probe-link.ts'
import { bounded } from './probe-link.ts'
import type { PagePort } from '@localix-code/hands'
import {
  readEpoch,
  readNavigating,
  readPageText,
  readPressed,
  readSnapshot,
} from '@localix-code/hands'
import { followed, loaded, settledLoad, START_MS } from './tab-load.ts'

/** Runs in the tab: until it shows `wanted` (its text, or a control's name or value as the
 *  outline gives it), at most `most` ms, looked for on a timer (animation frames stop in a tab in
 *  the background). Self-contained, as Chrome serializes it into the page. */
function waitText(wanted: string, most: number): Promise<{ shown: boolean; ms: number }> {
  const NAMES = ['aria-label', 'title', 'placeholder', 'alt']
  const named = () =>
    [...document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')].some((el) =>
      NAMES.some((name) => (el.getAttribute(name) ?? '').includes(wanted)),
    ) ||
    [...document.querySelectorAll('input,textarea,select')].some((el) =>
      (el as HTMLInputElement).value.includes(wanted),
    )
  const shows = () => (document.body?.innerText ?? '').includes(wanted) || named()
  const start = performance.now()
  return new Promise((resolve) => {
    const look = () => {
      const ms = performance.now() - start
      if (shows()) resolve({ shown: true, ms })
      else if (ms >= most) resolve({ shown: false, ms })
      else setTimeout(look, 100)
    }
    look()
  })
}

const moved = (done: boolean) => {
  if (!done) throw new Error('the page is still loading')
}

/** Tab `tab` as a page port. */
export function chromePage(tab: number, link: ProbeLink, injector: Injector): PagePort {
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
    epoch: async () => readEpoch(await link.call(tab, 'epoch', null)),
    act: async (act) => {
      await moving('act', act)
    },
    toolbar: async (control) => {
      const go = control === 'back' ? () => chrome.tabs.goBack(tab) : () => chrome.tabs.reload(tab)
      moved(await followed(tab, go, START_MS))
    },
    keys: async (keys, delay) => readPressed(await moving('keys', { keys, delay })),
    waitFor: async (text, most) => {
      const start = performance.now()
      for (;;) {
        const left = Math.max(0, most - (performance.now() - start))
        const seen = await bounded(
          injector.run(tab, waitText, [text, left]),
          left + 2000,
          `the page did not answer while waiting for "${text}": a dialog of its own may hold it`,
        )
        if (seen !== undefined) return { shown: seen.shown, ms: performance.now() - start }
        // The page went on to another document meanwhile: it is looked at once that has loaded.
        if (left === 0 || !(await loaded(tab))) return { shown: false, ms: most }
      }
    },
    read: async (offset, limit) => readPageText(await link.call(tab, 'read', { offset, limit })),
    told: () => link.told(tab),
  }
}
