/**
 * The app under the small window as the hands act in it (`PagePort`): each read and act is a
 * question of the shell's desk (`tauri-spot.ts`), whose answers have the probe's shapes, so an
 * agent works an app as it works a page. What the agent wants asked of the person waits for their word
 * (`app-press.ts`), a command of the app's menu is a control named by its path, and a place of the
 * last picture is the control that stands under it (`app-place.ts`).
 */
import type { Acted, PagePort, ProbeAct, Snapshot } from '@localix-code/hands'
import {
  named as namedIn,
  readSnapshot,
  readSought,
  readStand,
  readWaited,
  readActed,
} from '@localix-code/hands'
import type { MenuCommand } from '@localix-code/ui'

import type { SpotShell } from '../platform/tauri-spot.ts'
import { keysIn } from './app-keys.ts'
import type { Args, AppUnder, Known, Outline } from './app-known.ts'
import { appNow, follow } from './app-known.ts'
import { placed } from './app-place.ts'
import type { Asks } from './app-press.ts'
import { presses, STEP } from './app-press.ts'
import { pressWords } from './press-words.ts'

/** Before a menu command's path in its ref. */
const MENU = 'menu:'

const pathOf = ({ path }: MenuCommand): string => path.join(STEP)

/** The commands of the app's menu that can be chosen now, as controls. */
const menuOf = (app: string, items: readonly MenuCommand[]): Snapshot => ({
  epoch: 'menu',
  title: app,
  url: '',
  outline: '',
  bare: true,
  elements: items
    .filter(({ on }) => on)
    .map((item) => ({ ref: `${MENU}${pathOf(item)}`, role: 'menuitem', name: pathOf(item) })),
})

/** Brings a control into sight by its name; else looks for the text in the lists that draw only what is near;
 *  and says whether it is in the app at all. */
function seeker(
  ask: (what: string, args: Args) => Promise<unknown>,
  outline: Outline,
  whole: () => Promise<string>,
): PagePort['seek'] {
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

/** `asks`: puts a question to the person; `known` outlives one call of the tool,
 *  since a control is read in one and pressed in another. */
export function appPage(shell: SpotShell, under: AppUnder, asks: Asks, known: Known): PagePort {
  const { desk } = under
  const ask = async (what: string, args: Args) => {
    const reply = await shell.ask(desk, what, args)
    follow(under, known, reply)
    return reply
  }
  const outline: Outline = async (args = {}) => {
    const seen = readSnapshot(await ask('outline', args))
    known.controls.add(seen)
    return { ...seen, bare: true }
  }
  const wholeText = async (): Promise<string> => {
    const { before, after } = await shell.around(desk)
    return `${before}${after}`
  }
  const changed = async (most: number) => {
    await ask('around', { waits: '', within: most })
  }
  const {
    wants: asked,
    word,
    command,
    pressed,
  } = presses({
    ask,
    outline,
    asks,
    changed,
    known,
    app: under,
  })
  const pressKeys = keysIn(ask, word)
  let came: string | null = null
  let elsewhere: Promise<Snapshot> | null = null
  const anywhere = placed({ known, outline, ask, word, act: pressed })
  const acted = async (one: ProbeAct): Promise<Acted> => {
    // What an agent presses first tells what the person's words were for.
    const name = one.op === 'click' ? known.controls.get(one)?.name : undefined
    pressWords().acted(desk, name ?? null)
    if (!one.ref.startsWith(MENU)) return anywhere(one)
    if (one.op !== 'click') throw new Error('a menu command is only clicked')
    return command(one.ref.slice(MENU.length))
  }
  return {
    goto: () => Promise.reject(new Error('an app opens no address: `interact` in what it shows')),
    snapshot: async (wants) => {
      const named = wants?.named
      if (named?.includes(STEP) !== true) return outline({ ...wants })
      const { name: app } = appNow(under, known)
      const here = menuOf(app, await shell.command(desk, named.split(STEP)))
      if ('ref' in namedIn(here.elements, named)) return here
      // It may stand in another menu, which the agent is told: all of them are read for that once.
      elsewhere ??= shell.commands(desk).then((all) => menuOf(app, all))
      return elsewhere
    },
    asks: asked,
    act: acted,
    scroll: async (to) => readStand(await ask('scroll', { ...to })),
    seek: seeker(ask, outline, wholeText),
    type: async (text) => {
      pressWords().acted(desk, null)
      const told = await word({ does: 'Type', to: `“${text}”` })
      const { adds } = readActed(await ask('act', { op: 'insert', value: text }))
      came = [told, adds].filter((said) => typeof said === 'string').join(' ') || null
    },
    keys: async (keys, delay) => {
      pressWords().acted(desk, null)
      const done = await pressKeys(keys, delay)
      came = done.came
      return done.pressed
    },
    came: () => came,
    waitFor: async (text, most) => readWaited(await ask('around', { waits: text, within: most })),
    changed,
    read: async (offset, limit) => {
      const whole = await wholeText()
      return { text: whole.slice(offset, offset + limit), offset, total: whole.length }
    },
    told: () => [],
  }
}
