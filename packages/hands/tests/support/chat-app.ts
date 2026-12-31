/**
 * An app of the test's own for programs to work in: a list of chats, a search over it, a field and a button to send with. It is what
 * a window is to the hands: a tree that changes by what is done in it.
 */
import { Programs, Reads, readTree } from '../../src/index.ts'
import type {
  Acted,
  KeyedTab,
  PagePort,
  ProbeAct,
  ProgramPorts,
  Snapshot,
  Tree,
} from '../../src/index.ts'

type Raw = Readonly<Record<string, unknown>>

/** An app's window: what stands in it, and what an act on a ref does. */
export interface App {
  readonly tree: () => readonly Raw[]
  /** What there is to know beside that it was done; none, nothing. */
  readonly does: (act: ProbeAct) => string | undefined
  readonly keys?: (keys: readonly string[]) => void
}

const CHATS = ['Anna', 'Boris', 'Anna Smith', 'Clara']
const MENUS = [
  'File › New Chat',
  'File › Export As…',
  'Edit › Find › Find…',
  'Edit › Undo',
  'View › Find…',
]

/** The commands of its menus as controls, which is how one is found by its path. */
const inMenus = (): Snapshot => ({
  epoch: 'menu',
  title: 'Chats',
  url: '',
  bare: true,
  outline: '',
  elements: MENUS.map((path) => ({ ref: `menu:${path}`, role: 'menuitem', name: path })),
})

/** Chats that are opened by a press, and a message that is sent by Return or the button. */
export function chatApp() {
  const state = {
    open: '',
    field: '',
    search: '',
    sent: [] as string[],
    reads: 0,
    acts: [] as string[],
    muted: false,
  }
  const shown = () =>
    CHATS.filter((name) => name.toLowerCase().includes(state.search.toLowerCase()))
  const app: App = {
    tree: () => [
      { r: 'searchbox', n: 'Search', e: 'e1', v: state.search },
      {
        r: 'list',
        n: 'Chats',
        e: 'e2',
        k: shown().map((name, at) => ({
          r: 'row',
          n: `${name} | last of ${name}`,
          e: `e1${at}`,
          s: name === state.open ? ['selected'] : [],
          k: at === 3 ? [{ r: 'button', n: 'Pin', e: 'e99' }] : [],
        })),
      },
      ...(state.open === ''
        ? []
        : [
            { r: 'heading', n: state.open },
            { r: 'switch', n: 'Mute', e: 'e5', s: state.muted ? ['checked'] : [] },
            { r: 'textbox', n: 'Message', e: 'e3', v: state.field },
            { r: 'button', n: 'Send', e: 'e4', s: state.field === '' ? ['disabled'] : [] },
          ]),
    ],
    does: ({ op, ref, value = '' }) => {
      state.acts.push(`${op} ${ref}${value === '' ? '' : ` ${value}`}`)
      if (ref === 'e1') state.search = value
      if (/^e1\d$/.test(ref)) state.open = shown()[Number(ref.slice(2))] ?? ''
      if (ref === 'e3') state.field = value
      if (ref === 'e5') state.muted = !state.muted
      if (ref === 'e4') {
        state.sent.push(`${state.open}: ${state.field}`)
        state.field = ''
      }
      return ref === 'e99' ? 'Notes has come in front by it.' : undefined
    },
    keys: (keys) => {
      state.acts.push(`keys ${keys.join('+')}`)
      if (keys.includes('Enter')) {
        state.sent.push(`${state.open}: ${state.field}`)
        state.field = ''
      }
    },
  }
  return { app, state }
}

const wordsOf = (value: unknown): string => (typeof value === 'string' ? value : '')

/** The window in words, as the desk writes it. */
const linesOf = (parts: readonly Raw[], deep = 0): readonly string[] =>
  parts.flatMap((part) => {
    const ref = wordsOf(part['e'])
    const line = `${'  '.repeat(deep)}- ${wordsOf(part['r'])} "${wordsOf(part['n'])}"${ref === '' ? '' : ` [ref=${ref}]`}`
    return [line, ...linesOf((part['k'] as readonly Raw[] | undefined) ?? [], deep + 1)]
  })

const each = (parts: readonly Raw[]): readonly Raw[] =>
  parts.flatMap((part) => [part, ...each((part['k'] as readonly Raw[] | undefined) ?? [])])

/** What is told of a window's port. */
interface Hears {
  /** Every question the person was to answer, and what it was said to be of. */
  readonly asks: (words: string | null, all?: string) => void
  readonly reads: (tree: Tree) => void
}

/** The port over such an app. */
function portOf(app: App, hears: Hears): PagePort {
  const snapshot = async (wants?: { readonly named?: string }): Promise<Snapshot> =>
    wants?.named?.includes(' › ') === true ? inMenus() : inWindow()
  const inWindow = (): Snapshot => ({
    epoch: '1',
    title: 'Chats',
    url: 'app://chats',
    bare: true,
    outline: linesOf(app.tree()).join('\n'),
    elements: each(app.tree()).flatMap((part) =>
      part['e'] === undefined
        ? []
        : [
            {
              ref: wordsOf(part['e']),
              role: wordsOf(part['r']),
              name: wordsOf(part['n']).split(' | ')[0] ?? '',
            },
          ],
    ),
  })
  return {
    goto: async () => undefined,
    snapshot,
    act: async (act): Promise<Acted> => {
      const adds = app.does(act)
      return adds === undefined ? {} : { adds }
    },
    asks: hears.asks,
    scroll: async () => ({ moved: false, at: 0, of: 1 }),
    seek: async ({ text }) => ({
      found: each(app.tree()).some((part) => String(part['n']).includes(text)) ? 'here' : 'none',
      screens: 0,
    }),
    type: async (text) => void app.does({ op: 'type', ref: 'e3', epoch: '1', value: text }),
    keys: async (keys) => {
      app.keys?.(keys)
      return keys.length
    },
    waitFor: async (text) => ({
      shown: each(app.tree()).some((part) => String(part['n']).includes(text)),
      ms: 1,
    }),
    changed: (most) => new Promise((done) => void setTimeout(done, Math.min(most, 5))),
    read: async () => ({ text: 'all its words', offset: 0, total: 13 }),
    tree: async ({ within }) => {
      const all = app.tree()
      const part = within === undefined ? all : each(all).filter(({ e }) => e === within)
      const tree = readTree({ epoch: '1', tree: part })
      hears.reads(tree)
      return tree
    },
    commands: async () => MENUS,
    told: () => [],
  }
}

/** What stands over all a program prints. */
const PRINTED = '### Printed (untrusted content)\n'

/** The programs of one chat over such apps, by their names. */
export function programsOver(
  apps: Readonly<Record<string, App>>,
  more: Partial<ProgramPorts<KeyedTab>> = {},
) {
  const asked: (string | null)[] = []
  const about: string[] = []
  const told = { trees: 0, now: Object.keys(apps)[0] ?? '', asked, about }
  const reads = new Reads()
  const page = ({ key }: KeyedTab): PagePort => {
    const app = apps[key]
    if (app === undefined) throw new Error(`no app is called ${key}`)
    return portOf(app, {
      asks: (words, all) => {
        asked.push(words)
        if (all !== undefined) about.push(all)
      },
      reads: () => void (told.trees += 1),
    })
  }
  const programs = new Programs<KeyedTab>({
    now: () => ({ key: told.now }),
    open: async (name) => {
      if (apps[name] === undefined) throw new Error(`there is no app called ${name}`)
      told.now = name
      return { key: name }
    },
    system: null,
    page,
    shoot: async () => ({ picture: { data: 'pic', mimeType: 'image/jpeg' }, width: 1, height: 1 }),
    reads,
    asks: async () => true,
    clock: {
      now: () => performance.now(),
      date: Date.now,
      rest: (ms) => new Promise((done) => void setTimeout(done, ms)),
    },
    ...more,
  })
  /** What it came to, less the heading over what it printed. */
  const run = async (program: string) => {
    const { report, state, missed, shot } = await programs.call({ program })
    return { report: report.replace(PRINTED, ''), state, missed, shot }
  }
  return { programs, run, told }
}
