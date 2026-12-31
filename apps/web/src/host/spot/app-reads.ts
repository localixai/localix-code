/**
 * What only looks at an app's window: its controls as an outline or as things in one another, all its words, a text brought into sight. What was read
 * is remembered, since a control is read in one call of the tool and pressed in another, and a press is asked about by what it was.
 */
import { fields, string } from '@localix-code/contracts'
import type { PagePort } from '@localix-code/hands'
import {
  controlsOf,
  readSnapshot,
  readSought,
  readStand,
  readTree,
  readWaited,
} from '@localix-code/hands'

import type { Args, Known, Outline } from './app-known.ts'

type Ask = (what: string, args: Args) => Promise<unknown>

/** So much of a window's text is read at most. */
const MOST_TEXT = 200_000
const texts = fields({ before: string, after: string })

/** Brings a control into sight by its name; else looks for the text in the lists that draw only what is near;
 *  and says whether it is in the app at all. */
function seeker(ask: Ask, outline: Outline, whole: () => Promise<string>): PagePort['seek'] {
  return async ({ text, ...place }) => {
    const here = await outline({
      named: text,
      ...(place.ref === undefined ? {} : { within: place.ref }),
    })
    const sought = text.toLowerCase()
    const control = here.elements.find(({ name, says = '' }) =>
      `${name}\n${says}`.toLowerCase().includes(sought),
    )
    if (control !== undefined) {
      const view = { to: 'view', ref: control.ref, epoch: here.epoch }
      const { at } = readStand(await ask('scroll', view))
      return { found: 'here', screens: at }
    }
    if ((await whole()).toLowerCase().includes(sought)) return { found: 'folded', screens: 0 }
    return readSought(await ask('seek', { text, ...place }))
  }
}

export function readsOf(ask: Ask, known: Known) {
  const outline: Outline = async (args = {}) => {
    const seen = readSnapshot(await ask('outline', args))
    known.controls.add(seen)
    return { ...seen, bare: true }
  }
  /** The desk counts whole milliseconds: with a part of one it takes the question for another. */
  const waited = async (text: string, most: number) =>
    readWaited(await ask('around', { waits: text, within: Math.ceil(most) }))
  const whole = async (): Promise<string> => {
    const seen = texts(await ask('around', { most: MOST_TEXT, whole: true }))
    if (seen === null) throw new Error('its text could not be read')
    return `${seen.before}${seen.after}`
  }
  return {
    outline,
    /** Until something has changed, or for so long: whether something has. */
    changed: async (most: number): Promise<boolean> => (await waited('', most)).shown,
    waitFor: (text: string, most: number) => waited(text, most),
    seek: seeker(ask, outline, whole),
    read: async (offset, limit) => {
      const text = await whole()
      return { text: text.slice(offset, offset + limit), offset, total: text.length }
    },
    tree: async (wants) => {
      const seen = readTree(await ask('outline', { tree: true, ...wants }))
      const { epoch, parts } = seen
      known.controls.add({ epoch, title: '', url: '', outline: '', elements: controlsOf(parts) })
      return seen
    },
  } satisfies Pick<PagePort, 'changed' | 'waitFor' | 'seek' | 'read' | 'tree'> & {
    readonly outline: Outline
  }
}
