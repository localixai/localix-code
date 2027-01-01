/**
 * What the app's own pages say to each other of the small window: its page tells which chats it has before the person, so that
 * what one of them asks or ends with is not said twice. It is the channel every page of one origin has; what comes by it is
 * read as it comes (S18).
 */
import { array, fields, literal, string, tagged, type Decoder } from '@localix-code/contracts'
import type { PageChannel, ShownElsewhere } from '@localix-code/ui'
import { pageChannel, smallWindowOn } from '@localix-code/ui'

type Said =
  /** The chats the small window has before the person. */
  | { readonly kind: 'shows'; readonly chats: readonly string[] }
  /** A page of Localix Code's has begun, and hears what stands. */
  | { readonly kind: 'hello' }

const said: Decoder<Said> = tagged<'kind', Said>('kind', {
  shows: fields({ kind: literal('shows'), chats: array(string) }),
  hello: fields({ kind: literal('hello') }),
})

const NAME = 'localix-small-window'
/** What is half written goes by another (`followDraftWay`). */
export const DRAFTS = 'localix-drafts'

type Wire = Pick<PageChannel, 'say' | 'hear'>

let shared: Wire | undefined
/** This page's end of it. */
const wireOf = (): Wire => (shared ??= pageChannel(NAME))

type Hears = { readonly [K in Said['kind']]?: (what: Extract<Said, { kind: K }>) => void }

/** Hears what is said, by its kind, until the returned call. */
function hears(wire: Wire, heard: Hears): () => void {
  return wire.hear((message) => {
    const what = said(message)
    if (what !== null) (heard[what.kind] as ((what: Said) => void) | undefined)?.(what)
  })
}

/** What the small window shows, as Localix Code's own window hears it. */
export function smallWindowShows(
  isOn: () => boolean = smallWindowOn,
  wire: Wire = wireOf(),
): ShownElsewhere {
  let shown: ReadonlySet<string> = new Set()
  return {
    on: isOn,
    has: (chat) => shown.has(chat),
    follow: (changed) => {
      const stop = hears(wire, {
        shows: ({ chats }) => {
          shown = new Set(chats)
          changed()
        },
      })
      wire.say({ kind: 'hello' } satisfies Said)
      return stop
    },
  }
}

interface Telling {
  /** Tells every window which chats are shown now, where that changed. */
  readonly shows: () => void
  readonly stop: () => void
}

/** The small window's own end: `shown`, the chats it has before the person. */
export function tellsShown(shown: () => readonly string[], wire: Wire = wireOf()): Telling {
  let last = ''
  const show = (chats: readonly string[]) => {
    last = chats.join()
    wire.say({ kind: 'shows', chats } satisfies Said)
  }
  const stop = hears(wire, { hello: () => show(shown()) })
  show(shown())
  return {
    shows: () => {
      const chats = shown()
      if (chats.join() !== last) show(chats)
    },
    stop: () => {
      stop()
      show([])
    },
  }
}
