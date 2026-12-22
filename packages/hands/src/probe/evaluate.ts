/**
 * The probe's one way in from the native side, every call it answers, and a caller's script
 * started and its value written back as text.
 */
import { act } from './act'
import { aim, through, type ThroughArgs } from './aim'
import { arrive } from './arrive'
import { comment } from './feedback'
import { find, type FindArgs } from './find'
import { give, type GiveArgs } from './give'
import { keys, type KeysArgs } from './keys'
import { begin } from './network'
import { nth } from './nth'
import { locate, type LocateArgs, read, type ReadArgs } from './page-text'
import { epoch } from './refind'
import { scroll, type ScrollArgs } from './scroll'
import { seek, type SeekArgs } from './seek'
import { selection } from './selection'
import { settle } from './settle'
import { snapshot, type SnapshotArgs } from './snapshot'
import { chain, KEY, messageOf, resolved, send, stringify, textOf } from './start'
import type { ActArgs } from './target'
import { type Answer, answer, told } from './told'
import { grab, kept, type KeptArgs } from './typing'
import { wait, type WaitArgs } from './wait'

// `evaluate`: the caller's script runs in the page realm and its value comes back
// as compact text (the host that loads the probe says how it is started).
const MAX_EVAL = 8000
const cap = (s: string): string =>
  s.length > MAX_EVAL ? `${s.slice(0, MAX_EVAL)}… [truncated, ${s.length} chars]` : s
function serialize(v: unknown): string {
  if (v === undefined) return 'undefined'
  if (v === null) return 'null'
  if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v)
  if (typeof v === 'string') return cap(v)
  if (v instanceof Error) return cap(`${v.name}: ${v.message}`)
  if (v instanceof Element)
    return cap(`<${v.tagName.toLowerCase()}> ${(v.textContent || '').trim().replace(/\s+/g, ' ')}`)
  if (v instanceof NodeList || v instanceof HTMLCollection)
    return cap([...v].map(serialize).join('\n'))
  try {
    // The objects from the root down to the one being written: only one that holds itself is
    // circular, an object met twice in different places is written twice. `this` is the object
    // a value is a member of, so the way back up is known; `held` is what stands for a value in
    // the text (a Map as its entries), which is what its members are members of.
    const path: { readonly from: object; readonly held: unknown }[] = []
    return cap(
      stringify(
        v,
        function (this: unknown, _k: string, x: unknown) {
          while (path.length && nth(path, path.length - 1).held !== this) path.pop()
          if (typeof x === 'bigint') return String(x)
          if (typeof x !== 'object' || x === null) return x
          if (path.some((step) => step.from === x)) return '[Circular]'
          const held =
            x instanceof Map
              ? [...x.entries()]
              : x instanceof Set
                ? [...x]
                : x instanceof Error
                  ? `${x.name}: ${x.message}`
                  : x
          path.push({ from: x, held })
          return held
        },
        2,
      ) ?? '[unserializable]',
    )
  } catch {
    return '[unserializable]'
  }
}
// The caller's script, compiled by the native side (which a page's CSP cannot block), is
// started here once the probe watches what it sets off (its requests, the page's
// announcements); its value comes back over IPC like any other answer.
async function settled(start: () => unknown): Promise<{ result: string }> {
  begin()
  try {
    return { result: serialize(await start()) }
  } catch (error) {
    throw new Error(`the script threw: ${textOf(messageOf(error) || error)}`, { cause: error })
  }
}

/** How far the page is loaded, and whether it is in sight: a page out of sight draws nothing. */
const ready = () => ({ state: document.readyState, seen: document.visibilityState === 'visible' })

/** A call the native side makes, handed the arguments it wrote for it. */
type Call = (args: unknown) => unknown
// The host writes each call's arguments in the shape that call
// takes: they are read here as that shape, not checked again.
const CALLS: { readonly [name: string]: Call | null | undefined } = {
  __proto__: null,
  snapshot: (args) => snapshot(args as SnapshotArgs | null),
  epoch,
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
  settled: (args) => settled(args as () => unknown),
  ready,
  keys: (args) => keys(args as KeysArgs),
  locate: (args) => locate(args as LocateArgs),
  comment,
  answer: (args) => answer(args as Answer | null),
  find: (args) => find(args as FindArgs | null),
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

/** The native side's way in, and a popup's own close, put on the window. */
export function expose(): void {
  // A popup that closes itself (a sign-in done) has its tab closed: WebKit tells no one of it, so
  // the page says so, with its address, which names its tab.
  if (window.opener) {
    Object.defineProperty(window, 'close', {
      value() {
        send({ close: location.href })
      },
    })
  }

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
      // A call nobody waits for (id 0: commenting turned on, a step of find) is not answered,
      // so what the page told stays for the next reply that is read.
      const reply =
        id === '0'
          ? () => {}
          : (body: Reply) =>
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
