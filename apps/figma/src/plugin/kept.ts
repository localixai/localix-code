/**
 * What the plugin keeps between two openings, in Figma's own storage: on this computer, for this
 * plugin alone, never in the file, so nobody a file is shared with is given any of it. A change is so
 * at once for whoever asks next, and written in the order made.
 */
import type { Kept, WindowSize } from '../bridge.ts'
import { NOTHING_KEPT } from '../bridge.ts'

/** Each part under a key of its own: a draft too large to keep loses nothing else, and a window of
 *  the plugin in another file writes only what changed in it. */
const PARTS = ['pairing', 'folder', 'page'] as const
/** All three as one value, as the plugin kept them until 2026-12-25: read where a part has none. */
const WHOLE = 'kept'
const SIZE = 'size'

/** The window as it opens the first time, and the least it is made. */
const FIRST: WindowSize = { width: 400, height: 640 }
const LEAST: WindowSize = { width: 320, height: 360 }

/** What is kept, as this opening of the plugin has it: read once, then changed here first. */
let held: Promise<Kept> | null = null
let writing: Promise<unknown> = Promise.resolve()

async function read(): Promise<Kept> {
  const there = (await figma.clientStorage.getAsync(WHOLE)) as Partial<Kept> | undefined
  const parts = await Promise.all(
    PARTS.map(async (part) => [part, await figma.clientStorage.getAsync(part)] as const),
  )
  const own = Object.fromEntries(parts.filter(([, value]) => value !== undefined))
  const all: Kept = Object.assign({}, NOTHING_KEPT, there, own)
  // What is no pairing any more is none: the page asks for a code, never fails on it.
  return typeof all.pairing?.machine === 'string' ? all : Object.assign(all, { pairing: null })
}

/** The one value of an older version taken apart and gone, so that no pairing taken back stays in
 *  it. The draft last, once there is room for it. */
async function split(all: Kept): Promise<void> {
  if ((await figma.clientStorage.getAsync(WHOLE)) === undefined) return
  await figma.clientStorage.setAsync('pairing', all.pairing)
  await figma.clientStorage.setAsync('folder', all.folder)
  await figma.clientStorage.deleteAsync(WHOLE)
  await figma.clientStorage.setAsync('page', all.page)
}

export const kept = (): Promise<Kept> => (held ??= read())

export function keep(change: Partial<Kept>): Promise<unknown> {
  const next = kept().then((now) => Object.assign({}, now, change))
  held = next
  writing = writing
    .then(async () => {
      await split(await next)
      for (const part of PARTS)
        if (part in change) await figma.clientStorage.setAsync(part, change[part] ?? null)
      if (!('pairing' in change)) return
      // A pairing that would not be there next time is a code to type again: known now, and said.
      const there = (await figma.clientStorage.getAsync('pairing')) as Kept['pairing'] | undefined
      if (there?.machine !== change.pairing?.machine) throw new Error('it was not stored')
    })
    .catch((error: unknown) =>
      figma.notify(`Localix Code could not keep its settings: ${String(error)}`, { error: true }),
    )
  return writing
}

const bounded = ({ width, height }: WindowSize): WindowSize => ({
  width: Math.round(Math.max(LEAST.width, width)),
  height: Math.round(Math.max(LEAST.height, height)),
})

export async function keptSize(): Promise<WindowSize> {
  const last = (await figma.clientStorage.getAsync(SIZE)) as WindowSize | undefined
  return bounded(last ?? FIRST)
}

export function resize(asked: WindowSize): void {
  const size = bounded(asked)
  figma.ui.resize(size.width, size.height)
  void figma.clientStorage.setAsync(SIZE, size)
}
