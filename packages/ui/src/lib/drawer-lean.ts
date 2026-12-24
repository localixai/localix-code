/**
 * The drawer coming in under the chat as the system's Back leads there (`back-steps.ts`): the chat
 * leans aside with the gesture, as far as every layer gives way to it, and let go the drawer opens
 * from where it stands; taken back, the chat returns. The same places as a finger's own pull
 * (`drawer-pull.ts`), so both look one.
 */
import type { DrawerParts } from './drawer-pull.ts'
import { glideTo, place, release } from './drawer-pull.ts'

/** What the drawer pushes aside as it opens: the chat beside it and the window's top line. */
export function pushedBy(drawer: HTMLElement | null): readonly HTMLElement[] {
  const line = drawer?.closest('.lx-window')?.querySelector(':scope > .lx-title-line')
  return [drawer?.nextElementSibling, line].filter(
    (part): part is HTMLElement => part instanceof HTMLElement,
  )
}

/** The window's drawer, shut, and the chat it lies under; null where there is none. */
export function shutDrawer(): (DrawerParts & { readonly width: number }) | null {
  const sheet = document.querySelector<HTMLElement>('.lx-window[data-phone] .lx-nav-drawer')
  if (sheet === null) return null
  return { sheet, pushed: pushedBy(sheet), width: sheet.offsetWidth || innerWidth }
}

type Leaning = NonNullable<ReturnType<typeof shutDrawer>>

/** Leans the chat aside by `share` of the drawer's width. */
export const lean = (at: Leaning, share: number): void => place(at, at.width * share, at.width)

/** Lets go: the drawer glides `open` or shut in `ms`, then its own styles come back. */
export function leanTo(at: Leaning, open: boolean, ms: number): void {
  glideTo(at, open ? at.width : 0, at.width, ms)
  setTimeout(() => release(at), ms)
}
