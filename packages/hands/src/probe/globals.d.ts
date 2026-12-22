/**
 * What the probe's page has besides the DOM: the names its host writes into the script before it
 * runs, and the members of the window that the WebView and the probe itself put there.
 */

/** The names the host writes into the script: its build defines them (Chrome's `vite.config.ts`).
 *  Their spelling is the host's, not the probe's. */
interface HostNames {
  /** Whether the window is one nobody sees: `true` or `false`. */
  readonly __HEADLESS__: boolean
  /** How long a caller's script may run, in milliseconds. */
  readonly __SCRIPT_MS__: number
}
declare const { __HEADLESS__, __SCRIPT_MS__ }: HostNames

/** A native message handler: what WebKit or the WebView hands a page to post to the app. */
interface NativeHandler {
  postMessage(body: string): void
}

/** The native side's call, as it hands it in: its key, its id, the word its reply carries back,
 *  the call's name and its arguments. */
type HostCall = readonly [key: unknown, id: unknown, word: unknown, name: string, args: unknown]

interface Window {
  /** WebKit's own message handlers, where the engine is WebKit. */
  readonly webkit?: { readonly messageHandlers?: { readonly ipc?: NativeHandler } }
  /** The WebView's handler, which looks WebKit's up again on each call. */
  readonly ipc: NativeHandler
  /** The probe's one way in from the native side (evaluate.ts, `ENTRY`). */
  readonly __dloop_call?: (...call: HostCall) => boolean
  /** The host's own way into closed shadow trees (seen.ts, `SHADOWS`), where it has one. */
  readonly __dloop_shadows?: (e: Element) => ShadowRoot | null
  /** Set on a window whose dialogs the probe answers (told.ts, `QUIET`). */
  readonly __dloop_quiet?: boolean
}

interface String {
  /** The string with each lone surrogate replaced (Safari 16.4 and later). */
  toWellFormed(): string
}
