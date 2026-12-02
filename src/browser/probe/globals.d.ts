//! What the probe's page has besides the DOM: the names Rust writes into the script before it
//! runs, and the members of the window that the WebView and the probe itself put there.

/** Whether the window is one nobody sees: `true` or `false`, written in by tab_view.rs. */
declare const __HEADLESS__: boolean
/** How long a caller's script may run, in milliseconds, written in by script.rs. */
declare const __SCRIPT_MS__: number

/** A native message handler: what WebKit or the WebView hands a page to post to the app. */
interface NativeHandler {
  postMessage(body: string): void
}

interface Window {
  /** WebKit's own message handlers, where the engine is WebKit. */
  readonly webkit?: { readonly messageHandlers?: { readonly ipc?: NativeHandler } }
  /** The WebView's handler, which looks WebKit's up again on each call. */
  readonly ipc: NativeHandler
  /** The probe's one way in from the native side (evaluate.ts). */
  readonly __dloop_call?: (key: unknown, id: unknown, word: unknown, name: string, args: unknown) => boolean
  /** Set on a window whose dialogs the probe answers (told.ts). */
  readonly __dloop_quiet?: boolean
}

interface String {
  /** The string with each lone surrogate replaced (Safari 16.4 and later). */
  toWellFormed(): string
}
