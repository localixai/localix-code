/**
 * The window's ground under the system's bars follows the page's: the page tells the window
 * whether it is light (`LocalixWindow.setLight`, where the shell has a ground), so the bars'
 * icons turn dark on a light ground, each time the person's colour mode or the system's changes.
 * Coming back to the app the page is laid out again: the phone's web view may keep the sizes it
 * had while hidden.
 */

/**
 * Whether the page shows light, from the Appearance it is told (`applyPreferences`,
 * `data-appearance`: light, dark, or system and none) and the system's.
 */
export function isLight(appearance: string | undefined, systemLight: boolean): boolean {
  if (appearance === 'light') return true
  if (appearance === 'dark') return false
  return systemLight
}

/** Tells `tell` the page's ground now and at each change of either scheme, glass state, or size. */
export function followGround(tell: (light: boolean) => void, sized = false): void {
  const media = matchMedia('(prefers-color-scheme: light)')
  const root = document.documentElement
  const say = () => tell(isLight(root.dataset['appearance'], media.matches))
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

/** Syncs visual viewport height and virtual keyboard inset CSS vars only when metrics change. */
function syncVisualViewport(): void {
  const viewport = window.visualViewport
  if (viewport === null || viewport === undefined) return
  const root = document.documentElement
  const height = Math.round(viewport.height)
  const keyboard = Math.max(
    0,
    Math.round(window.innerHeight - viewport.height - viewport.offsetTop),
  )
  if (height !== lastViewportHeight) {
    lastViewportHeight = height
    root.style.setProperty('--viewport-height', `${height}px`)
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
  if (open && window.scrollY > 0) window.scrollTo(0, 0)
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
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') resume()
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) resume()
  })
  document.addEventListener('resume', resume)
}
