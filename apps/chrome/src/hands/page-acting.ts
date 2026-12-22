/**
 * Acting in a Chrome tab: a real pointer and keyboard sent by Chrome's debugger (`held-tabs.ts`) to
 * the place the probe aims at (`real-acts.ts`); where Chrome gives the tab to no debugger the
 * page's own events stand in, made by the probe. After an act the page is watched until it is
 * quiet, the requests it sent are answered and drawn, and the load it started has its document.
 */
import type { GivenFile } from '@localix-code/contracts'
import type { DialogAnswer, PagePort } from '@localix-code/hands'
import { placed, readActed, readPressed, readSettled } from '@localix-code/hands'

import type { Held, HeldTabs } from './held-tabs.ts'
import type { ProbeLink } from './probe-link.ts'
import { carryOut } from './real-acts.ts'
import { KEYED, pressChord, typeText } from './real-keys.ts'
import type { LoadWatch } from './tab-load.ts'
import { START_MS, watchLoad } from './tab-load.ts'

/** What a tab's port is made of, shared by every tab of one agent. */
export interface PageParts {
  readonly link: ProbeLink
  readonly held: HeldTabs
  /** Whether this Chrome runs on a Mac, whose editing chords are its own. */
  readonly mac: () => Promise<boolean>
  /** Reads the files an upload names, by the program the agent works for. */
  readonly files: (paths: readonly string[]) => Promise<readonly GivenFile[]>
}

/** The most keys one call presses. */
const MOST_KEYS = 500

/** How many times over a page's answer may ask its server for more and still be waited for. */
const ROUNDS = 3

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Whether the probe says the page is in sight; one that does not answer is taken to be. */
const inSight = (value: unknown): boolean =>
  typeof value !== 'object' || value === null || !('seen' in value) || value.seen !== false

/** A page out of sight held, so that it draws while it is read. */
export async function awake(
  tab: number,
  { link, held }: Pick<PageParts, 'link' | 'held'>,
): Promise<void> {
  if (held.has(tab) || inSight(await link.call(tab, 'ready', null).catch(() => null))) return
  await held.hold(tab)
}

/** A page just loaded given the moment it needs to draw itself (`probe/arrive.ts`). A page no
 *  probe reaches (Chrome's own, one that went on again) is taken as it is. */
export async function arrived(tab: number, parts: Pick<PageParts, 'link' | 'held'>): Promise<void> {
  await awake(tab, parts)
    .then(() => parts.link.call(tab, 'arrive', null))
    .catch(() => undefined)
}

/** What is watched over an act: since when, the load it may start, and what the probe is told of
 *  the act as it settles. */
interface After {
  readonly from: number
  readonly load: LoadWatch
  readonly args: unknown
}

/** The acts of a page's port, and how the running call answers the page's dialogs. */
export interface Acting extends Pick<PagePort, 'act' | 'type' | 'keys'> {
  readonly armed: () => DialogAnswer | null
}

export function acting(tab: number, parts: PageParts, armed: () => DialogAnswer | null): Acting {
  const { link, held, mac, files } = parts

  /** What follows an act: the page quiet, its requests answered, its load followed. */
  const after = async (hold: Held | null, { from, load, args }: After): Promise<void> => {
    const settle = () =>
      link.call(tab, 'settle', args).then(readSettled, () => ({ navigating: true, strayed: null }))
    const first = await settle()
    if (first.strayed !== null)
      throw new Error(`covered: ${first.strayed} came in the way as it was pressed`)
    let { navigating } = first
    for (let round = 0; round < ROUNDS && !navigating; round++) {
      if (hold === null || !(await hold.watch.quiet(from))) break
      navigating = (await settle()).navigating
    }
    const { moved } = await load.end(navigating ? START_MS : 0)
    if (moved) await arrived(tab, parts)
  }

  /** An act carried out, by `real` where the tab is held, else by the page's `own` events. */
  const moving = async <T>(
    real: (hold: Held) => Promise<T>,
    own: () => Promise<T>,
    args: unknown,
  ): Promise<T> => {
    const hold = await held.hold(tab)
    const from = performance.now()
    held.begin(tab, armed())
    const load = watchLoad(tab)
    try {
      const value = await (hold === null ? own() : real(hold))
      await after(hold, { from, load, args })
      return value
    } finally {
      load.stop()
      held.end(tab)
    }
  }

  const pressed = async ({ send }: Held, keys: readonly string[], delay: number) => {
    const onMac = await mac()
    const run = keys.slice(0, MOST_KEYS)
    for (const [at, key] of run.entries()) {
      if (at > 0) await pause(delay)
      await pressChord(send, key, onMac)
    }
    return run.length
  }

  return {
    armed,
    act: (act) => {
      const { frame, ref, epoch } = placed(act)
      const bare = { ...act, ref, epoch }
      return moving(
        (hold) => carryOut({ tab, link, hold, files }, act),
        async () => readActed(await link.call(tab, 'act', bare, frame)),
        frame === 0 ? bare : null,
      )
    },
    type: (text) =>
      moving(
        ({ send }) => typeText(send, text, KEYED.test(text)),
        async () => {
          await link.call(tab, 'act', { op: 'insert', value: text })
        },
        null,
      ),
    keys: (keys, delay) =>
      moving(
        (hold) => pressed(hold, keys, delay),
        async () => readPressed(await link.call(tab, 'keys', { keys, delay })),
        null,
      ),
  }
}
