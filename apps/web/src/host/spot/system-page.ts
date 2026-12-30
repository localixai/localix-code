/**
 * What the system itself shows over every app, as the hands act in it: the icons at the right end of
 * the menu bar and what they open, Notification Centre and Control Centre; and the Dock, which the
 * pointer brings from its edge of the screen as a person's does. The same questions of the
 * desk as the app's (`app-page.ts`), of another place. An icon opens with no question, but where the
 * person is in another app by now; what is pressed in what it opened is pressed as in any app. A panel shuts as the
 * person presses anything outside of it, an answer to such a question too: it is opened again then.
 */
import type { PagePort, ProbeAct, Snapshot } from '@localix-code/hands'
import { isPoint, readActed, readSnapshot } from '@localix-code/hands'

import type { SpotShell } from '../platform/tauri-spot.ts'
import type { AppUnder, Known } from './app-known.ts'
import { appPage } from './app-page.ts'
import type { Asks } from './app-press.ts'
import { NOT_YET, SAID_NO } from './app-press.ts'

/** Its tab, and the desk's name for the place. */
export const SYSTEM = 'system'

/** The edges and corners of the screen, where the pointer brings what hides there: the Dock. */
const EDGES: ReadonlySet<string> = new Set([
  'top',
  'bottom',
  'left',
  'right',
  'top left',
  'top right',
  'bottom left',
  'bottom right',
])
/** Before an edge in its ref. */
const EDGE = 'edge:'

const never = (why: string) => () => Promise.reject(new Error(why))

/** The desk's word for a person who is in another app, where what opens would lie over their work. */
const isAway = (error: unknown): boolean => /^(Error: )?away:/.test(String(error))

/** Opens again what an icon had open, the Dock brought back first where it is one of its. */
function reopener(ask: SpotShell['ask'], desk: number, known: Known): () => Promise<boolean> {
  return async () => {
    const { opener, edge } = known
    if (opener === null) return false
    const { control, op } = opener
    const look = async () => {
      const seen = readSnapshot(await ask(desk, 'outline', { named: control.name }))
      const icon = seen.elements.find(
        ({ role, name }) => role === control.role && name === control.name,
      )
      return icon === undefined ? null : { ref: icon.ref, epoch: seen.epoch }
    }
    let icon = await look()
    // The Dock has gone in again meanwhile.
    if (icon === null && edge !== null) {
      await ask(desk, 'act', { op: 'hover', value: edge })
      icon = await look()
    }
    if (icon === null) return false
    await ask(desk, 'act', { op, ...icon })
    return true
  }
}

/** The words the person is asked by, over the app they are in now. */
const overWords = (isEdge: boolean, pressed: string): string => {
  if (isEdge) return 'Bring up what hides at the edge of the screen here?'
  return `Open ${pressed === '' ? 'the menu bar’s panel' : `“${pressed}”`} here?`
}

/** An edge of the screen by its name, as a control; null, the name is none's. */
const edgeNamed = (named: string | undefined): Snapshot | null => {
  const edge = named?.trim().toLowerCase() ?? ''
  if (!EDGES.has(edge)) return null
  const elements = [{ ref: `${EDGE}${edge}`, role: 'edge', name: edge }]
  return { epoch: 'edge', title: '', url: '', outline: '', bare: true, elements }
}

export function systemPage(
  shell: SpotShell,
  { desk }: AppUnder,
  asks: Asks,
  known: Known,
): PagePort {
  /** The person has said yes to what is done now: it is done before their eyes. */
  let agreed = false
  /** What is pressed now, by name. */
  let pressed = ''
  const asksHere: Asks = async (words, yes) => {
    const said = await asks(words, yes)
    agreed = said === true
    return said
  }
  const ask: SpotShell['ask'] = (at, what, args) =>
    shell.ask(at, what, { ...args, place: SYSTEM, ...(agreed ? { quiet: false } : {}) })
  const shown: SpotShell['ask'] = async (at, what, args) => {
    try {
      return await ask(at, what, args)
    } catch (error) {
      if (!isAway(error)) throw error
      const said = await asksHere(overWords(args?.['op'] === 'hover', pressed), 'Open')
      if (said !== true) throw new Error(said === null ? NOT_YET : SAID_NO, { cause: error })
      return ask(at, what, args)
    }
  }
  const reopen = reopener(ask, desk, known)
  const of: SpotShell = {
    ...shell,
    ask: shown,
    command: never('the app’s own menu is in the tab `app`'),
  }
  const page = appPage(
    of,
    { desk, name: 'macOS', settings: false, stays: true, reopen },
    asksHere,
    known,
  )
  const whole = async () => (await page.snapshot()).outline
  const rest = async ({ op, ref }: ProbeAct) => {
    if (op !== 'hover')
      throw new Error('the pointer only rests at an edge of the screen: `hover` it')
    known.edge = ref.slice(EDGE.length)
    agreed = false
    return readActed(await shown(desk, 'act', { op, value: known.edge }))
  }
  const act = async (one: ProbeAct) => {
    if (one.ref.startsWith(EDGE)) return rest(one)
    if (isPoint(one.ref) || isPoint(one.value ?? ''))
      throw new Error('a place is of the app’s picture: name a control here')
    const control = known.controls.get(one)
    pressed = control?.name ?? ''
    agreed = false
    const acted = await page.act(one)
    if (control?.role === 'icon' && one.op !== 'hover') known.opener = { control, op: one.op }
    return acted
  }
  return {
    ...page,
    act,
    snapshot: async (wants) => edgeNamed(wants?.named) ?? page.snapshot(wants),
    // Its outline has all of it, what is scrolled away too.
    scroll: never('nothing is scrolled here: the outline has all of it'),
    seek: async ({ text }) => {
      const isThere = (await whole()).toLowerCase().includes(text.toLowerCase())
      return { found: isThere ? 'here' : 'none', screens: 0 }
    },
    read: async (offset, limit) => {
      const text = await whole()
      return { text: text.slice(offset, offset + limit), offset, total: text.length }
    },
    type: never('text goes to the app: `fill` a field here'),
    keys: (keys, delay) => {
      agreed = false
      return page.keys(keys, delay)
    },
  }
}
