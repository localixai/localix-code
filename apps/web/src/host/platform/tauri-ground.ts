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

/** Tells `tell` the page's ground now and at each change of either scheme, and, `sized`, of the
 *  window's size too (a phone's ground is not a wider window's: a Fold opened or shut). */
export function followGround(tell: (light: boolean) => void, sized = false): void {
  const media = matchMedia('(prefers-color-scheme: light)')
  const root = document.documentElement
  const say = () => tell(isLight(root.dataset['appearance'], media.matches))
  media.addEventListener('change', say)
  if (sized) addEventListener('resize', say)
  new MutationObserver(say).observe(root, {
    attributes: true,
    attributeFilter: ['data-appearance'],
  })
  say()
}

/** Lays the page out again as it comes back to the front. */
export function watchResume(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') window.dispatchEvent(new Event('resize'))
  })
}
