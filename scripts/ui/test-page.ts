//! What the pages' tests share: one of the app's pages in happy-dom, typed as the browser's DOM the
//! page's own code is written against, with the globals its scripts put on its window; and what a
//! test looks for, found or failed where it was looked for.
import { Window as HappyWindow } from 'happy-dom'

/** What a page posts to the window, as its native channel takes it. */
export interface Ipc {
  postMessage(text: string): void
}

/** A page's window, with the globals `G` its scripts put there and the native channel. */
export type Page<G extends object = object> = Window & typeof globalThis & G & { ipc: Ipc }

/** A page in a window of its own that runs scripts, and how to close it once the test ends. */
export function open<G extends object = object>(): { window: Page<G>; close: () => Promise<void> } {
  const happy = new HappyWindow({ settings: { disableJavaScriptEvaluation: false } })
  return { window: happy as unknown as Page<G>, close: () => happy.happyDOM.close() }
}

/** `found`, or the test fails naming `what`. */
export function sure<T>(found: T | null | undefined, what: string): T {
  if (found == null) throw new Error(`${what} is not there`)
  return found
}

/** The element `selector` names under `root`, or the test fails. */
export function one<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  return sure(root.querySelector<T>(selector), selector)
}

/** Every element `selector` names under `root`, in order. */
export function all<T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] {
  return [...root.querySelectorAll<T>(selector)]
}

/** A file of the app's sources (`src/`), as its page loads it. */
export function source(path: string): Promise<string> {
  return Bun.file(new URL(`../../src/${path}`, import.meta.url)).text()
}

/** What the page between `<tag>` and `</tag>` holds in `html`. */
export function between(html: string, tag: string): string {
  return sure(html.split(`<${tag}>`)[1]?.split(`</${tag}>`)[0], `<${tag}>`)
}
