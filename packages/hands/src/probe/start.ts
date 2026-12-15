/**
 * The probe's start: the run's two secrets, the builtins it keeps as the page had them before any
 * script of the page's ran, and how a message reaches the native side.
 *
 * The page side of the browser tool (modules bundled into one script): an atomic snapshot of what
 * a person can see and use, the execution of one action on an element that snapshot observed, and
 * the person's comments. Installed before any page script runs, so what is kept here is the
 * original of each builtin, not what a page puts in its place later: the IPC post,
 * `JSON.stringify`, `Reflect.apply` and the DOM methods the comment card is built with. Two
 * secrets come in with the script, and no page can read them out of the bundle's closure: the
 * run's token, which seals every message to the native side, and the key a call must carry to be
 * the native side's (a page may call the probe's way in too, and is refused). What a caller hands
 * in does reach these modules: a screenshot's CSS `selector` (`locate`) and the caller's script
 * (`settled`); an action otherwise names an observed element by its ref.
 */
import { nth } from './nth'

const TOKEN = '__TOKEN__'
export const KEY = '__CALL_KEY__'

/** A builtin taken off its prototype, called as `f(self, ...args)`. */
export type Kept<Self, F> = F extends (...args: infer A) => infer R
  ? (self: Self, ...args: A) => R
  : never
export type Builtin = (self: unknown, ...args: unknown[]) => unknown

// The builtins, as they are now. A page may later replace a prototype's method, getter or
// iterator; the probe calls these instead, so what it hands them (its own elements, its
// listeners, its replies) never reaches the page's code. Each is called as `f(self, ...args)`.
const apply = Reflect.apply
const described = Reflect.getOwnPropertyDescriptor
const keysOf = Object.keys
const isArray = Array.isArray
// `o[name]`: what an object holds under a name only known as a string.
export const read: (o: object, name: string) => unknown = Reflect.get
/** An array with no prototype: nothing a page puts on Array's reaches it. */
export const bare = <T>(): T[] => Object.setPrototypeOf([], null)
/** The method, getter or setter `kind` of `name` on `proto` as it is now, or null where there is none. */
export const part = (
  proto: object | null | undefined,
  name: PropertyKey,
  kind: 'value' | 'get' | 'set',
): Builtin | null => {
  const d = proto && described(proto, name)
  const f = d && d[kind]
  return typeof f === 'function' ? (self, ...args) => apply(f, self, args) : null
}
function method<P extends object, K extends keyof P>(proto: P, name: K): Kept<P, P[K]> | null
function method(proto: object, name: PropertyKey): Builtin | null {
  return part(proto, name, 'value')
}
function getter<P extends object, K extends keyof P>(proto: P, name: K): ((self: P) => P[K]) | null
function getter(proto: object, name: PropertyKey): Builtin | null {
  return part(proto, name, 'get')
}
function setter<P extends object, K extends keyof P>(
  proto: P,
  name: K,
): ((self: P, value: P[K]) => void) | null
function setter(proto: object, name: PropertyKey): Builtin | null {
  return part(proto, name, 'set')
}
/** What calling a builtin the engine lacks does: it fails, as calling the missing one would. */
export const missing = (): never => {
  throw new TypeError('the engine lacks a builtin the probe keeps')
}
/** `Object.hasOwn`, else `hasOwnProperty` as the probe started with it. */
export const hasOwn: (o: object, k: PropertyKey) => boolean =
  Object.hasOwn || (method(Object.prototype, 'hasOwnProperty') ?? missing)
export const later = setTimeout
export const nextFrame = requestAnimationFrame
// `then` as the probe started with it, called on a promise of its own.
const thenKept = part(Promise.prototype, 'then', 'value') ?? missing
/** `promise.then(ok, failed)` through the kept `then`: a page's own `then` never sees the call. */
export const chain = (
  promise: unknown,
  ok: (value: unknown) => unknown,
  failed?: (error: unknown) => unknown,
): Promise<unknown> => thenKept(promise, ok, failed) as Promise<unknown>
export const resolved = Promise.resolve.bind(Promise)
export const dom = {
  make: method(Document.prototype, 'createElement') ?? missing,
  pointed: method(Document.prototype, 'elementFromPoint') ?? missing,
  allIn: method(Document.prototype, 'querySelectorAll') ?? missing,
  count: getter(NodeList.prototype, 'length') ?? missing,
  attr: method(Element.prototype, 'setAttribute') ?? missing,
  shadow: method(Element.prototype, 'attachShadow') ?? missing,
  remove: method(Element.prototype, 'remove') ?? missing,
  matches: method(Element.prototype, 'matches') ?? missing,
  rect: method(Element.prototype, 'getBoundingClientRect') ?? missing,
  append: method(Node.prototype, 'appendChild') ?? missing,
  // Handed whatever an event's path holds, a node or not: what is no node it refuses (feedback.ts).
  contains: part(Node.prototype, 'contains', 'value') ?? missing,
  parent: getter(Node.prototype, 'parentNode') ?? missing,
  connected: getter(Node.prototype, 'isConnected') ?? missing,
  text: setter(Node.prototype, 'textContent') ?? missing,
  focus: method(HTMLElement.prototype, 'focus') ?? missing,
  showPopover: method(HTMLElement.prototype, 'showPopover'),
  hidePopover: method(HTMLElement.prototype, 'hidePopover') ?? missing,
  value: getter(HTMLTextAreaElement.prototype, 'value') ?? missing,
  listen: method(EventTarget.prototype, 'addEventListener') ?? missing,
  path: method(Event.prototype, 'composedPath') ?? missing,
  prevent: method(Event.prototype, 'preventDefault') ?? missing,
  stop: method(Event.prototype, 'stopPropagation') ?? missing,
  stopAll: method(Event.prototype, 'stopImmediatePropagation') ?? missing,
  key: getter(KeyboardEvent.prototype, 'key') ?? missing,
  shift: getter(KeyboardEvent.prototype, 'shiftKey') ?? missing,
}

/** What JavaScript's `String` makes of a value a page or a caller handed in, whatever its kind:
 *  the probe writes such values as the page would print them. */
export const textOf = (value: unknown): string => String(value)

/** What a thrown value says, as `error?.message` reads it: an Error's message, else undefined. */
export const messageOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'message' in error ? error.message : undefined

export const stringify = JSON.stringify
// A string cut in the middle of an emoji ends in half a surrogate pair, which JSON.stringify
// writes as an escape the native side cannot parse: the whole reply would be dropped.
const toWellFormed = method(String.prototype, 'toWellFormed')
export const replace = method(String.prototype, 'replace') ?? missing
const wellFormed = (s: string): string =>
  toWellFormed
    ? toWellFormed(s)
    : replace(s, /[\ud800-\udbff][\udc00-\udfff]|[\ud800-\udfff]/g, (m) =>
        m.length === 2 ? m : '�',
      )
// A message as data alone, before it is written: objects and arrays copied with no prototype,
// so neither a page's `toJSON` on Object or Array nor a setter it put there rewrites a reply,
// and functions left out as JSON leaves them out.
const MAX_DEPTH = 64
const plain = (v: unknown, depth = 0): unknown => {
  if (typeof v === 'string') return wellFormed(v)
  if (typeof v === 'function' || typeof v === 'symbol') return undefined
  if (typeof v !== 'object' || v === null) return v
  if (depth > MAX_DEPTH) throw new TypeError('the reply is nested too deep')
  if (isArray(v)) {
    const out = bare<unknown>()
    for (let i = 0; i < v.length; i++) out[i] = plain(v[i], depth + 1)
    return out
  }
  const out: Record<string, unknown> = Object.create(null)
  const names = keysOf(v)
  for (let i = 0; i < names.length; i++) {
    const name = nth(names, i)
    out[wellFormed(name)] = plain(read(v, name), depth + 1)
  }
  return out
}

// How a message is posted, fixed as the probe starts (`connect`).
let post: (body: string) => void = missing
// Every message to the native side: the token in front as plain text (an object holding it
// could be read by a page's `toJSON`), then the JSON.
export const send = (message: unknown): void => post(`${TOKEN}\n${stringify(plain(message))}`)

/** The probe starts in this window: a headless one keeps the person's typing out, and the post
 *  to the native side is found. */
export function start(): void {
  // An invisible window nobody can see must not take what a person types elsewhere: real
  // (trusted) keys and text input are dropped. The probe's own events are synthetic and pass.
  if (__HEADLESS__) {
    for (const type of [
      'keydown',
      'keypress',
      'keyup',
      'beforeinput',
      'input',
      'paste',
      'compositionstart',
    ]) {
      addEventListener(
        type,
        (event) => {
          if (!event.isTrusted) return
          event.stopImmediatePropagation()
          event.preventDefault()
        },
        { capture: true },
      )
    }
  }
  // The native handler itself where there is one: `window.ipc.postMessage` looks it up again on
  // each call, so a page could put its own in between and read what is sent.
  const handler = window.webkit?.messageHandlers?.ipc
  post = handler ? kept(handler) : window.ipc.postMessage.bind(window.ipc)
}

/** The native handler's own `postMessage`, read once and called through the kept `apply`. */
function kept(handler: NativeHandler): (body: string) => void {
  const postMessage = read(handler, 'postMessage')
  if (typeof postMessage !== 'function') return missing
  return (body) => {
    apply(postMessage, handler, [body])
  }
}
