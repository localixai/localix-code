/**
 * The window's ground under the system's bars follows the page's: the page tells the window
 * whether it is light (`LocalixWindow.setLight`, where the shell has a ground), so the bars'
 * icons turn dark on a light ground, each time the person's colour mode or the system's changes.
 * Coming back to the app the page is laid out again: the phone's web view may keep the sizes it
 * had while hidden.
 */

import { holdPage } from './keyboard-drag.ts'
import { focusOnTap, keyboardLiesOver } from './keyboard-tap.ts'

/** Whether the person fixed the Appearance, rather than leave it to the system. */
const isFixed = (appearance: string | undefined): boolean =>
  appearance === 'light' || appearance === 'dark'

/**
 * Whether the page shows light, from the Appearance it is told (`applyPreferences`,
 * `data-appearance`: light, dark, or system and none) and the system's.
 */
export function isLight(appearance: string | undefined, systemLight: boolean): boolean {
  return isFixed(appearance) ? appearance === 'light' : systemLight
}

/** Tells `tell` the page's ground now and at each change of either scheme, glass state, or size:
 *  whether it is light, and whether that follows the system. A window fixed to one appearance
 *  answers this page's media query with it, so one that follows must be let go of. */
export function followGround(
  tell: (light: boolean, follows: boolean) => void,
  sized = false,
): void {
  const media = matchMedia('(prefers-color-scheme: light)')
  const root = document.documentElement
  const say = () => {
    const { appearance } = root.dataset
    tell(isLight(appearance, media.matches), !isFixed(appearance))
  }
  media.addEventListener('change', say)
  if (sized) addEventListener('resize', say)
  new MutationObserver(say).observe(root, {
    attributes: true,
    attributeFilter: [
      'data-appearance',
      'data-level',
      'data-reduced',
      'data-contrast',
      'data-full',
    ],
  })
  say()
}

const relayout = () => {
  window.dispatchEvent(new Event('resize'))
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
}

let lastViewportHeight: number | null = null
let lastKeyboardHeight: number | null = null
let lastKeyboardOpen: boolean | null = null

/** The page's height and the keyboard's, in px, from the visual viewport. With no keyboard on
 *  screen to make room for (a pointer that is not a finger: the Mac), no height is set and the
 *  page is the window's own (`100dvh`): a height read here goes stale when the window grows and
 *  the web view tells no viewport resize, leaving the window empty under the page. `pageHeight` is
 *  the root's, never the window's `innerHeight`: Safari takes off that one what it moved the page
 *  by, and the keyboard would read as none. A pinch makes the viewport smaller, not the screen. */
export function viewportOf(
  viewport: { readonly height: number; readonly scale: number },
  pageHeight: number,
  touch: boolean,
): { readonly height: number | null; readonly keyboard: number } {
  if (!touch) return { height: null, keyboard: 0 }
  const height = Math.round(viewport.height * viewport.scale)
  return { height, keyboard: Math.max(0, Math.round(pageHeight - height)) }
}

/** How far a page may be zoomed and still count as not: the scale is a fraction, never quite 1. */
const ZOOMED = 1.01

/** Puts back a page that Safari moved up to show the field typed in, or let a finger drag up over
 *  the keyboard: the page fits what is left of the screen, so moved it only leaves it empty.
 *  Zoomed in, the move is the person's own. */
function putBack(viewport: VisualViewport): void {
  if (viewport.scale > ZOOMED) return
  if (viewport.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0)
}

/** Syncs visual viewport height and virtual keyboard inset CSS vars only when metrics change. */
function syncVisualViewport(): void {
  const viewport = window.visualViewport
  if (viewport === null || viewport === undefined) return
  const root = document.documentElement
  const touch = matchMedia('(pointer: coarse)').matches
  const { height, keyboard } = viewportOf(viewport, root.clientHeight, touch)
  if (height !== lastViewportHeight) {
    lastViewportHeight = height
    if (height === null) root.style.removeProperty('--viewport-height')
    else root.style.setProperty('--viewport-height', `${height}px`)
  }
  if (keyboard !== lastKeyboardHeight) {
    lastKeyboardHeight = keyboard
    root.style.setProperty('--keyboard-height', `${keyboard}px`)
  }
  const open = keyboard > 80
  if (open !== lastKeyboardOpen) {
    lastKeyboardOpen = open
    root.toggleAttribute('data-keyboard', open)
  }
  if (touch) putBack(viewport)
}

/** Brings the field typed in into sight in what scrolls round it, once the page has its height over
 *  the keyboard: the tap that focused it scrolled nothing. */
function showTyped(): void {
  const { activeElement, documentElement } = document
  if (!documentElement.hasAttribute('data-keyboard')) return
  // Mid-way the page is still taller than what is left, and a scroll would move all of it.
  if ((activeElement?.closest('.lx-window')?.getAnimations().length ?? 0) > 0) return
  activeElement?.scrollIntoView({ block: 'nearest' })
}

/** Where the keyboard is laid over the page: a tapped field is focused with no scroll, a drag
 *  never moves the page, and its height eases with the keyboard (`data-keyboard-over`, the ui's `page.css`). */
function watchKeyboardOver(viewport: VisualViewport): void {
  document.documentElement.toggleAttribute('data-keyboard-over', true)
  focusOnTap(document)
  holdPage(document)
  viewport.addEventListener('resize', showTyped)
  document.addEventListener('transitionend', (event) => {
    if (event.propertyName === 'height' && event.target instanceof Element)
      if (event.target.matches('.lx-window')) showTyped()
  })
}

const resume = () => {
  syncVisualViewport()
  relayout()
}

/** Lays the page out again as it comes back to the front or thaws from mobile browser sleep. */
export function watchResume(): void {
  const viewport = window.visualViewport
  if (viewport !== null && viewport !== undefined) {
    syncVisualViewport()
    viewport.addEventListener('resize', syncVisualViewport)
    viewport.addEventListener('scroll', syncVisualViewport)
    // The window's own resize too: a web view may not tell the viewport's when the window grows.
    window.addEventListener('resize', syncVisualViewport)
    if (keyboardLiesOver()) watchKeyboardOver(viewport)
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resume()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) resume()
  })
  document.addEventListener('resume', resume)
}
