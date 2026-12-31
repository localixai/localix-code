/**
 * A shell whose desk tells of one small app, Safari with a form and a file in it, and of the system's
 * own place, and records what it was asked.
 */
import type { SpotShell } from '../../src/host/platform/tauri-spot.ts'
import type { AppUnder } from '../../src/host/spot/app-known.ts'
import type { Places } from '../../src/host/spot/app-programs.ts'

const OUTLINE = {
  epoch: '1',
  title: 'Registration',
  url: 'https://a.example/form',
  outline: '- textbox "Name" [ref=e1]\n- button "Send" [ref=e2]\n- button "Next" [ref=e3]',
  elements: [
    { ref: 'e1', role: 'textbox', name: 'Name' },
    { ref: 'e2', role: 'button', name: 'Send' },
    { ref: 'e3', role: 'button', name: 'Next' },
    { ref: 'e4', role: 'switch', name: '', of: 'Books' },
    { ref: 'e5', role: 'searchbox', name: 'Search' },
    { ref: 'e6', role: 'textbox', name: '', says: 'note.txt' },
    { ref: 'e7', role: 'menuitem', name: 'Move to Trash' },
    { ref: 'e8', role: 'button', name: 'back' },
    { ref: 'e10', role: 'button', name: 'Trash' },
  ],
}

const SYSTEM = {
  epoch: 's1',
  title: 'macOS',
  url: 'app://system',
  outline: '- button "Clear All" [ref=e3]\n- toolbar "Menu bar"\n  - icon "Clock" [ref=e1]',
  elements: [
    { ref: 'e1', role: 'icon', name: 'Clock' },
    { ref: 'e3', role: 'button', name: 'Clear All' },
    { ref: 'e2', role: 'button', name: 'Don’t Allow' },
  ],
}

export const SAFARI = { desk: 1, name: 'Safari', settings: false }

/** A session that is in that one app, or, null, whose person has left it. */
export const placesOf = (now: () => AppUnder | null = () => SAFARI): Places => ({
  under: () => {
    const app = now()
    return app === null ? [] : [app]
  },
  go: () => Promise.reject(new Error('no such app')),
  moved: () => Promise.resolve(),
})

export type Asked = Readonly<Record<string, unknown>>

/** An outline as things, which is how a program reads it. */
export const treeOf = ({ epoch, elements }: { epoch: string; elements: readonly Asked[] }) => ({
  epoch,
  tree: elements.map(({ ref, role, name, value }) => ({ r: role, n: name, e: ref, v: value })),
})

/** What the desk tells: the window, the system's own place, or the one control at a point. */
const outlineOf = (args: Asked, over: readonly object[]): unknown => {
  if (args['at'] !== undefined) return { ...OUTLINE, outline: '', elements: over }
  const seen = args['place'] === 'system' ? SYSTEM : OUTLINE
  return args['tree'] === true ? treeOf(seen) : seen
}

/** The words of the window, or that what was waited for is there. As the desk does it: a wait that is not told in whole milliseconds is no wait to it, but the other question. */
const aroundOf = ({ waits, within }: Asked): unknown =>
  typeof waits === 'string' && Number.isInteger(within ?? 0)
    ? { shown: true, ms: 0 }
    : { before: 'All the words ', after: 'of it' }

/** `over`: what stands under a place of the picture; `chosen`: what is chosen in the app. */
export function shell(over: readonly object[] = [], chosen: readonly string[] = []) {
  const asked: (readonly [string, unknown])[] = []
  const answers: Readonly<Record<string, unknown>> = {
    shut: {},
    keys: { pressed: 1 },
    scroll: { moved: true, at: 2, of: 5 },
    seek: { found: 'none', screens: 0 },
    'press-command': {},
    chosen: { names: chosen.slice(0, 3), count: chosen.length, mark: chosen.join('/') },
    picture: { data: 'AA==', width: 300, height: 400 },
  }
  const port = {
    ask: (_desk: number, what: string, args: Asked = {}) => {
      asked.push([what, args])
      if (what === 'act') return Promise.resolve({ menu: args['op'] === 'context' })
      if (what === 'around') return Promise.resolve(aroundOf(args))
      return Promise.resolve(what === 'outline' ? outlineOf(args, over) : answers[what])
    },
    command: (_desk: number, path: readonly string[]) => {
      asked.push(['command', path])
      return Promise.resolve([
        { path: ['File', 'Export As…'], keys: '', on: true },
        { path: ['File', 'Print…'], keys: '⌘P', on: false },
        { path: ['Mailbox', 'Erase Deleted Items'], keys: '', on: true },
      ])
    },
    commands: () =>
      Promise.resolve([{ path: ['View', 'Print Preview'], keys: '', on: true }]).finally(() =>
        asked.push(['commands', null]),
      ),
  } as unknown as SpotShell
  return { port, asked, of: (name: string) => asked.filter(([what]) => what === name) }
}

/** A desk whose controls go: what it told of last is all that can be acted on. */
export function redrawn(place: 'app' | 'system') {
  const asked: (readonly [string, Asked])[] = []
  const now = { look: 1, elements: [] as readonly Asked[], away: false }
  const icon = { ref: 'e9', role: 'icon', name: 'Clock' }
  const panel = [
    { ref: 'e20', role: 'slider', name: 'volume' },
    { ref: 'e21', role: 'button', name: 'Send' },
    { ref: 'e22', role: 'button', name: 'Next' },
  ]
  const ask = async (_desk: number, what: string, args: Asked = {}): Promise<unknown> => {
    asked.push([what, args])
    if (what === 'outline') {
      const elements = [...now.elements, ...(place === 'system' ? [icon] : [])]
      const seen = { epoch: `${now.look}.1`, elements }
      if (args['tree'] === true) return treeOf(seen)
      return { ...seen, title: '', url: 'app://x', outline: '- text "x"' }
    }
    if (what !== 'act') return { shown: false, ms: 0 }
    if (now.away && args['quiet'] !== false) throw new Error('away: the person is in another app')
    if (args['epoch'] !== `${now.look}.1`) throw new Error('stale: another outline now')
    if (args['ref'] === 'e9') return ((now.elements = panel), {})
    if (!now.elements.some(({ ref }) => ref === args['ref'])) throw new Error('stale: it is gone')
    return {}
  }
  const shuts = () => (now.elements = [])
  const acts = () => asked.filter(([what]) => what === 'act').map(([, args]) => args['ref'])
  return { port: { ask } as unknown as SpotShell, now, panel, shuts, acts }
}
