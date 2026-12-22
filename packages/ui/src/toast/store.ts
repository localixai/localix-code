/**
 * The one toast of every host (the browser, the Mac, the phone): a short notice docked at the
 * bottom centre on desktop and at the top centre on phones, replaced by the next. Its look says
 * how serious it is: something done, a calm failure (it did not happen, nothing is wrong), or a
 * serious one (red, and it stays until closed). A part of the ui says a failure here, never with
 * a block of its own in place; routine states (nothing to read, no repository) are no toast at
 * all. Pure: no React, no timer.
 */

const TOAST_LOOKS = ['done', 'calm', 'error'] as const
export type ToastLook = (typeof TOAST_LOOKS)[number]

/** One quiet action button on a toast (e.g. Open or Show after a file finishes saving). */
interface ToastAction {
  readonly label: string
  readonly run: () => void
}

/** Optional secondary line and action button passed to `showToast`. */
export interface ToastOptions {
  readonly detail?: string | undefined
  readonly action?: ToastAction | undefined
}

export interface Toast {
  /** New for each toast, so a timer armed for one never closes the next. */
  readonly id: number
  readonly text: string
  readonly look: ToastLook
  readonly detail?: string | undefined
  readonly action?: ToastAction | undefined
}

let shown: Toast | null = null
let seq = 0
const heard = new Set<() => void>()
const tell = () => {
  for (const listener of heard) listener()
}

/** Shows `text`, replacing whatever toast is showing. */
export function showToast(
  text: string,
  look: ToastLook = 'done',
  { detail, action }: ToastOptions = {},
): void {
  seq += 1
  shown = {
    id: seq,
    text,
    look,
    ...(detail ? { detail } : {}),
    ...(action === undefined ? {} : { action }),
  }
  tell()
}

/** Closes toast `id`, unless a newer one took its place. */
export function dismissToast(id: number): void {
  if (shown?.id !== id) return
  shown = null
  tell()
}

/** The toast showing now, or null. */
export const toastNow = (): Toast | null => shown

/** Hears each change of the toast; returns how to stop. */
export function onToast(listener: () => void): () => void {
  heard.add(listener)
  return () => heard.delete(listener)
}
