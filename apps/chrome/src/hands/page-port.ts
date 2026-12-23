/**
 * A Chrome tab as `interact` drives it (`PagePort`). Reading is the probe's (`probe-link.ts`), in
 * the page and in its frames of other sites; a page out of sight is held before it is read, so
 * that it draws. Acting is `page-acting.ts`'s: a real pointer and keyboard, and what follows an
 * act. An address, back and reload go by Chrome's tabs, their loads followed (`tab-load.ts`).
 */
import type { DialogAnswer, Notice, PagePort, Snapshot } from '@localix-code/hands'
import {
  hasFrames,
  joined,
  placed,
  readPageText,
  readSnapshot,
  readSought,
  readStand,
  readWaited,
} from '@localix-code/hands'

import type { PageParts } from './page-acting.ts'
import { acting, arrived, awake } from './page-acting.ts'
import { framesOf, readFrames } from './tab-frames.ts'
import type { Load } from './tab-load.ts'
import { followed } from './tab-load.ts'

/** A load that ended in no page of the address's is an error the agent reads. */
export function came({ here, failed }: Load): void {
  if (failed !== null)
    throw new Error(`Chrome could not load it (${failed}) and shows its own error page`)
  if (!here) throw new Error('the page is still loading')
}

type Reading = Pick<PagePort, 'snapshot' | 'scroll' | 'seek' | 'waitFor' | 'read'>

/** How tab `tab` is read. */
function reading(tab: number, parts: PageParts): Reading {
  const { link } = parts
  /** The epochs of the page and its frames as last read, which a part `within` is read by. */
  let epochs = ''

  /** One part of the page, in the frame it is in. */
  const part = async (within: string): Promise<Snapshot> => {
    const { frame, ref, epoch } = placed({ ref: within, epoch: epochs })
    return readSnapshot(await link.call(tab, 'snapshot', { within: ref, epoch }, frame))
  }

  /** The page, with what its frames of other sites show where it shows one, or is asked a name. */
  const whole: PagePort['snapshot'] = async (ask) => {
    const top = readSnapshot(await link.call(tab, 'snapshot', ask ?? null))
    if (ask?.named === undefined && !hasFrames(top.outline)) return top
    const frames = await framesOf(tab).catch(() => [])
    return joined(top, await readFrames(link, tab, { frames, ask }))
  }

  /** A probe call on a place of the page, in the frame it is in. */
  const at = async (name: string, ask: { readonly ref?: string; readonly epoch?: string }) => {
    await awake(tab, parts)
    if (ask.ref === undefined) return link.call(tab, name, ask)
    const { frame, ref, epoch } = placed({ ref: ask.ref, epoch: ask.epoch ?? '' })
    return link.call(tab, name, { ...ask, ref, epoch }, frame)
  }

  return {
    snapshot: async (ask) => {
      await awake(tab, parts)
      if (ask?.within !== undefined) return part(ask.within)
      const seen = await whole(ask)
      epochs = seen.epoch
      return seen
    },
    scroll: async (ask) => readStand(await at('scroll', ask)),
    seek: async (ask) => readSought(await at('seek', ask)),
    // The probe's own wait; a page gone on to another document meanwhile is asked again there.
    waitFor: async (text, most) => {
      await awake(tab, parts)
      return readWaited(await link.call(tab, 'wait', { text, most }))
    },
    read: async (offset, limit) => {
      await awake(tab, parts)
      return readPageText(await link.call(tab, 'read', { offset, limit }))
    },
  }
}

/** How tab `tab` goes to an address and along its history; `armed` as for its acts. */
function going(
  tab: number,
  parts: PageParts,
  armed: () => DialogAnswer | null,
): Pick<PagePort, 'goto' | 'toolbar'> {
  const { link, held } = parts
  const go = async (start: () => Promise<unknown>): Promise<void> => {
    held.allowed(tab)
    came(await followed(tab, start))
    await arrived(tab, parts)
  }
  const GO = {
    back: () => chrome.tabs.goBack(tab).catch(() => link.history(tab, -1)),
    forward: () => chrome.tabs.goForward(tab).catch(() => link.history(tab, 1)),
    reload: () => chrome.tabs.reload(tab),
  }
  return {
    goto: async (url) => {
      // A page that asks whether to leave with changes unsaved is left: the address was asked for.
      held.begin(tab, armed() ?? { accept: true, text: null })
      try {
        await go(() => chrome.tabs.update(tab, { url }))
      } finally {
        held.end(tab)
      }
    },
    toolbar: (control) => go(GO[control]),
  }
}

/** What the page told since it was last asked, by its probe and by the debugger; and, once, why
 *  the tab is driven without one. */
function toldIn(tab: number, { link, held }: PageParts): readonly Notice[] {
  const why = held.whyNot(tab)
  const text = `(not the page's words) Chrome lets nobody press here as a person does (${why}): what is done is done by the page's own events, which some pages do not take`
  return [
    ...link.told(tab),
    ...(held.now(tab)?.watch.drain() ?? []),
    ...(why === null ? [] : [{ kind: 'hold', text }]),
  ]
}

/** Tab `tab` as a page port, for one call. */
export function chromePage(tab: number, parts: PageParts): PagePort {
  let answer: DialogAnswer | null = null
  const armed = () => answer
  return {
    ...reading(tab, parts),
    ...going(tab, parts, armed),
    ...acting(tab, parts, armed),
    told: () => toldIn(tab, parts),
    dialog: (said) => {
      answer = said
    },
  }
}
