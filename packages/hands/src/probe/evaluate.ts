/**
 * The probe's one way in from the native side, and every call it answers.
 */
import { act } from './act'
import { aim, through, type ThroughArgs } from './aim'
import { arrive } from './arrive'
import { give, type GiveArgs } from './give'
import { keys, type KeysArgs } from './keys'
import { locate, type LocateArgs, read, type ReadArgs } from './page-text'
import { scroll, type ScrollArgs } from './scroll'
import { seek, type SeekArgs } from './seek'
import { selection } from './selection'
import { settle } from './settle'
import { snapshot, type SnapshotArgs } from './snapshot'
import { chain, KEY, messageOf, resolved, send, textOf } from './start'
import type { ActArgs } from './target'
import { told } from './told'
import { grab, kept, type KeptArgs } from './typing'
import { wait, type WaitArgs } from './wait'

/** How far the page is loaded, and whether it is in sight: a page out of sight draws nothing. */
const ready = () => ({ state: document.readyState, seen: document.visibilityState === 'visible' })

/** A call the native side makes, handed the arguments it wrote for it. */
type Call = (args: unknown) => unknown
// The host writes each call's arguments in the shape that call
// takes: they are read here as that shape, not checked again.
const CALLS: { readonly [name: string]: Call | null | undefined } = {
  __proto__: null,
  snapshot: (args) => snapshot(args as SnapshotArgs | null),
  act: (args) => act(args as ActArgs),
  aim: (args) => aim(args as ActArgs),
  through: (args) => through(args as ThroughArgs),
  grab: (args) => grab(args as ActArgs),
  kept: (args) => kept(args as KeptArgs),
  give: (args) => give(args as GiveArgs),
  settle: (args) => settle(args as ActArgs | null),
  arrive,
  scroll: (args) => scroll(args as ScrollArgs),
  seek: (args) => seek(args as SeekArgs),
  read: (args) => read(args as ReadArgs | null),
  ready,
  keys: (args) => keys(args as KeysArgs),
  locate: (args) => locate(args as LocateArgs),
  wait: (args) => wait(args as WaitArgs | null),
  selection,
}

/** What the probe answers a call with: its value, or what went wrong. */
type Reply = { readonly ok: unknown } | { readonly err: string }

/** The name of the probe's one way in, on its window: the host calls it by this name. */
export const ENTRY = '__dloop_call'

// The call `name` names, run on `args`; a name of no call fails, and its reply says so.
const run = (name: string, args: unknown): unknown => {
  const call = CALLS[name]
  if (!call) throw new TypeError(`${name} is not a call of the probe`)
  return call(args)
}

/** The native side's way in, put on the window. */
export function expose(): void {
  // The one way in from the native side: a call carries the run's call key (a page's own call to
  // this function, without it, does nothing), its id, and the word its reply must carry back,
  // which only the native side and the page it was sent to ever see: a page in another tab never
  // answers for this one. What the page told since the last reply goes with this one (told.ts).
  Object.defineProperty(window, ENTRY, {
    // Read by place, never destructured: a page's iterator on Array's prototype would be handed
    // the key.
    value(...call: HostCall) {
      const id = call[1]
      const word = call[2]
      if (call[0] !== KEY || typeof id !== 'string' || typeof word !== 'string') return false
      const name = call[3]
      const args = call[4]
      const reply = (body: Reply) =>
        send({ ...body, id, word, ...(told.length ? { told: told.splice(0) } : {}) })
      const started = chain(resolved(), () => run(name, args))
      void chain(
        started,
        (ok) => reply({ ok: ok ?? null }),
        (error) => reply({ err: textOf(messageOf(error) || error) }),
      )
      return true
    },
  })
}
