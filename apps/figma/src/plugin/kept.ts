/**
 * What the plugin keeps between two openings, in Figma's own storage: on this computer, for this
 * plugin alone, never in the file, so nobody a file is shared with is given any of it. A change is so
 * at once for whoever asks next, and written in the order made.
 */
import type { Kept, WindowSize } from '../bridge.ts'
import { NOTHING_KEPT } from '../bridge.ts'

const KEPT = 'kept'
const SIZE = 'size'

/** The window as it opens the first time, and the least it is made. */
const FIRST: WindowSize = { width: 400, height: 640 }
const LEAST: WindowSize = { width: 320, height: 360 }

/** What is kept, as this opening of the plugin has it: read once, then changed here first. */
let held: Promise<Kept> | null = null
let writing: Promise<unknown> = Promise.resolve()

async function read(): Promise<Kept> {
  const there = (await figma.clientStorage.getAsync(KEPT)) as Partial<Kept> | undefined
  const all = Object.assign({}, NOTHING_KEPT, there)
  // What is no pairing any more is none: the page asks for a code, never fails on it.
  return typeof all.pairing?.machine === 'string' ? all : Object.assign(all, { pairing: null })
}

export const kept = (): Promise<Kept> => (held ??= read())

export function keep(change: Partial<Kept>): Promise<unknown> {
  const next = kept().then((now) => Object.assign({}, now, change))
  held = next
  writing = writing
    .then(async () => {
      const value = await next
      await figma.clientStorage.setAsync(KEPT, value)
      // A pairing that would not be there next time is a code to type again: known now, and said.
      const there = (await figma.clientStorage.getAsync(KEPT)) as Partial<Kept> | undefined
      if (there?.pairing?.machine !== value.pairing?.machine) throw new Error('it was not stored')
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
