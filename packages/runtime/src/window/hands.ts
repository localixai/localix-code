/**
 * A host's browser hands in a chat's `window` tool: the window's own pages (the Mac's in-app
 * browser) as tabs beside the chat's files and terminals, in the one tool and its one schema. The
 * host gives the hands (`packages/hands` composed with its platform's pages, at its composition
 * root, since the hands sit above the runtime); here only their kinds, fields, words and tabs join
 * the tool's, and each action reaches them by what it names: `open` a `browser` (or an address),
 * `interact`, `screenshot` and `close` on a tab of theirs (or, with no tab, the page last used),
 * and `steps` and `guide`, which are theirs alone.
 */
import { textOf } from './input.ts'
import type { WindowAct, WindowTab } from './tool.ts'

type Input = Readonly<Record<string, unknown>>

/** The hands of one chat, as the host composed them. */
export interface WindowHands {
  /** The kinds of tab they open: `browser`. */
  readonly kinds: readonly string[]
  /** What the tool's description says of them. */
  readonly description: string
  /** Their fields, in the tool's schema beside the shared ones. */
  readonly fields: Readonly<Record<string, object>>
  /** Whether tab `key` is one of theirs; with none, whether they have a page last used. */
  readonly owns: (key: string | null) => boolean
  readonly tabs: () => readonly WindowTab[]
  /** Their actions by name: `open`, `interact`, `screenshot`, `close`, `steps`, `guide`. */
  readonly acts: Readonly<Record<string, WindowAct>>
}

/** The actions that act on a tab: the hands' when the tab is theirs. */
const ON_A_TAB = ['interact', 'screenshot', 'close'] as const

/** The actions only the hands have. */
const THEIRS = ['steps', 'guide'] as const

/** The kinds a field of their own names. */
const NAMED_BY = [
  ['url', 'browser'],
  ['path', 'file'],
  ['device', 'device'],
] as const

/** The kind an `open` asks for: as named, else a browser for an address, a file for a path, a
 *  device for its name, else a terminal. */
export const openKind = (input: Input): string =>
  textOf(input, 'kind') ??
  NAMED_BY.find(([field]) => textOf(input, field) !== null)?.[1] ??
  'terminal'

/** `acts` with the hands joined: what names a tab of theirs, or a browser, goes to them. */
export function withHands(
  acts: Readonly<Record<string, WindowAct>>,
  hands: WindowHands | null,
): Readonly<Record<string, WindowAct>> {
  if (hands === null) return acts
  const theirs = (action: string): WindowAct | undefined => hands.acts[action]
  const routed = (action: string, own: WindowAct | undefined): WindowAct => {
    const their = theirs(action)
    return (input) =>
      their !== undefined && hands.owns(textOf(input, 'tab')?.trim() ?? null)
        ? their(input)
        : own === undefined
          ? Promise.reject(new Error(`no tab to ${action} beside this chat: \`list\` says what is`))
          : own(input)
  }
  const joined: Record<string, WindowAct> = { ...acts }
  for (const action of ON_A_TAB) joined[action] = routed(action, acts[action])
  const open = theirs('open')
  const ownOpen = acts['open']
  joined['open'] = (input) =>
    hands.kinds.includes(openKind(input)) && open !== undefined
      ? open(input)
      : ownOpen === undefined
        ? Promise.reject(new Error('nothing opens here'))
        : ownOpen(input)
  for (const action of THEIRS) {
    const their = theirs(action)
    if (their !== undefined) joined[action] = their
  }
  return joined
}
