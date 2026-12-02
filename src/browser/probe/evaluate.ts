//! The probe's one way in from the native side, every call it answers, and a caller's script
//! started and its value written back as text.
import { act, type ActArgs, type LocateArgs, locate, read, type ReadArgs, settle } from './act'
import { comment } from './feedback'
import { find, type FindArgs } from './find'
import { keys, type KeysArgs } from './keys'
import { begin } from './network'
import { epoch } from './refind'
import { snapshot } from './snapshot'
import { nth } from '../../../scripts/ui/shared/nth'
import { apply, KEY, messageOf, resolved, send, stringify, then } from './start'
import { type Answer, answer, told } from './told'

// `evaluate`: the caller's script runs in the page realm and its value comes back
// as compact text (see `script_forms` in script.rs for how it is started).
const MAX_EVAL = 8000
function serialize(v: unknown): string {
  const cap = (s: string) => (s.length > MAX_EVAL ? `${s.slice(0, MAX_EVAL)}… [truncated, ${s.length} chars]` : s)
  if (v === undefined) return 'undefined'
  if (v === null || ['number', 'boolean', 'bigint'].includes(typeof v)) return String(v)
  if (typeof v === 'string') return cap(v)
  if (v instanceof Error) return cap(`${v.name}: ${v.message}`)
  if (v instanceof Element) return cap(`<${v.tagName.toLowerCase()}> ${(v.textContent || '').trim().replace(/\s+/g, ' ')}`)
  if (v instanceof NodeList || v instanceof HTMLCollection) return cap([...v].map(serialize).join('\n'))
  try {
    // The objects from the root down to the one being written: only one that holds itself is
    // circular, an object met twice in different places is written twice. `this` is the object
    // a value is a member of, so the way back up is known; `held` is what stands for a value in
    // the text (a Map as its entries), which is what its members are members of.
    const path: { readonly from: object, readonly held: unknown }[] = []
    return cap(stringify(v, function (this: unknown, _k: string, x: unknown) {
      while (path.length && nth(path, path.length - 1).held !== this) path.pop()
      if (typeof x === 'bigint') return String(x)
      if (typeof x !== 'object' || x === null) return x
      if (path.some((step) => step.from === x)) return '[Circular]'
      const held = x instanceof Map ? [...x.entries()] : x instanceof Set ? [...x]
        : x instanceof Error ? `${x.name}: ${x.message}` : x
      path.push({ from: x, held })
      return held
    }, 2) ?? '[unserializable]')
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
    throw new Error(`the script threw: ${messageOf(error) || error}`)
  }
}

const ready = () => document.readyState

/** A call the native side makes, handed the arguments it wrote for it. */
type Call = (args: unknown) => unknown
// The native side writes each call's arguments (webview.rs, script.rs) in the shape that call
// takes: they are read here as that shape, not checked again.
const CALLS: { readonly [name: string]: Call | null | undefined } = {
  __proto__: null,
  snapshot,
  epoch,
  act: (args) => act(args as ActArgs),
  settle: (args) => settle(args as ActArgs),
  read: (args) => read(args as ReadArgs | null),
  settled: (args) => settled(args as () => unknown),
  ready,
  keys: (args) => keys(args as KeysArgs),
  locate: (args) => locate(args as LocateArgs),
  comment,
  answer: (args) => answer(args as Answer | null),
  find: (args) => find(args as FindArgs | null),
}

/** What the probe answers a call with: its value, or what went wrong. */
type Reply = { readonly ok: unknown } | { readonly err: string }

/** The native side's way in, and a popup's own close, put on the window. */
export function expose(): void {
  // A popup that closes itself (a sign-in done) has its tab closed: WebKit tells no one of it, so
  // the page says so, with its address, which names its tab.
  if (window.opener) {
    Object.defineProperty(window, 'close', {
      value() { send({ close: location.href }) },
    })
  }

  // The one way in from the native side: a call carries the run's call key (a page's own call to
  // this function, without it, does nothing), its id, and the word its reply must carry back,
  // which only the native side and the page it was sent to ever see: a page in another tab never
  // answers for this one. What the page told since the last reply goes with this one (told.ts).
  Object.defineProperty(window, '__dloop_call', {
    value(key: unknown, id: unknown, word: unknown, name: string, args: unknown) {
      if (key !== KEY || typeof id !== 'string' || typeof word !== 'string') return false
      const call = CALLS[name]
      // A call nobody waits for (id 0: commenting turned on, a step of find) is not answered,
      // so what the page told stays for the next reply that is read.
      const reply = id === '0'
        ? () => {}
        : (body: Reply) => send({ ...body, id, word, ...(told.length ? { told: told.splice(0) } : {}) })
      const started = apply(then, resolved(), [() => call!(args)])
      apply(then, started, [(ok: unknown) => reply({ ok: ok ?? null }), (error: unknown) => reply({ err: String(messageOf(error) || error) })])
      return true
    },
  })
}
