/**
 * What the app's window lets the page tell it (`LocalixWindow`, the phone plugin's bridge,
 * `src-tauri/plugins/phone`): a touch to play, whether the ground is light, to step behind the
 * other apps, that the page takes the system's Back (its gesture then told as it goes, `BackFollow`
 * in the plugin), and the strips at the screen's edges the system keeps for that gesture. Each is
 * called straight from the page, so a touch is felt with the tap and not a round trip later.
 * Absent (a browser, iOS), each says it could not.
 */
interface Bridge {
  readonly feel?: (touch: string) => void
  readonly setLight?: (light: boolean) => void
  /** The page's ground as `#rrggbb`, painted under the system's bars so they read as the page. */
  readonly setGround?: (hex: string) => void
  readonly toBack?: () => void
  readonly takeBack?: () => void
  /** Whether Back would leave the app now, so the system may show it as it goes. */
  readonly backLeaves?: (leaves: boolean) => void
  /** The keys come to the page, the keyboard shown, from a web page that had them. */
  readonly keys?: () => void
  /** The edges' strips as JSON (`{"left":24,"right":24}`, the page's pixels). */
  readonly edges?: () => string
}

const bridge = (): Bridge | undefined =>
  (globalThis as unknown as { LocalixWindow?: Bridge }).LocalixWindow

/**
 * Plays `touch` through the window; false where it has no bridge. Each method is called on the
 * bridge itself: Android's injected object refuses a method taken off it ("can't be invoked on a
 * non-injected object").
 */
export function windowFeel(touch: string): boolean {
  const window = bridge()
  if (window?.feel === undefined) return false
  window.feel(touch)
  return true
}

/** An opaque `rgb()`/`rgba()` colour as `#rrggbb`; null for any other (a see-through one). */
export function hexOf(colour: string): string | null {
  const parts = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(colour.trim())
  if (parts === null || (parts[4] !== undefined && Number(parts[4]) < 1)) return null
  return `#${parts
    .slice(1, 4)
    .map((part) => Number(part).toString(16).padStart(2, '0'))
    .join('')}`
}

// The ground last told, so a resize that keeps it tells the window nothing.
let told = ''

/**
 * Tells the window whether the page is light (its bars' icons) and the page's own ground, read
 * from the page (`body`), so the strip under the system's bars is the page's colour at every size
 * and in either scheme, never a near one of the shell's.
 */
export function windowLight(light: boolean): void {
  const window = bridge()
  if (window === undefined) return
  const hex = hexOf(getComputedStyle(document.body).backgroundColor)
  if (hex !== null && hex !== told && window.setGround !== undefined) {
    told = hex
    window.setGround(hex)
  }
  window.setLight?.(light)
}

/** Brings the keys to the page, the keyboard shown; nothing where the caret does it. */
export const windowKeys = (): void => bridge()?.keys?.()

export const windowToBack = (): void => bridge()?.toBack?.()

/** Tells the window the page takes Back from now on; false where it has no bridge for it. */
export function windowTakeBack(): boolean {
  const window = bridge()
  if (window?.takeBack === undefined) return false
  window.takeBack()
  return true
}

/** Tells the window whether Back would leave the app now. */
export const windowBackLeaves = (leaves: boolean): void => bridge()?.backLeaves?.(leaves)

/** The strips at the screen's edges as the window last measured them; null where it cannot. */
export function windowEdges(): { readonly left: number; readonly right: number } | null {
  const window = bridge()
  if (window?.edges === undefined) return null
  return edgesOf(window.edges())
}

/** The strips read from the window's JSON; null for anything that does not read as two widths. */
export function edgesOf(text: unknown): { readonly left: number; readonly right: number } | null {
  if (typeof text !== 'string') return null
  try {
    const value = JSON.parse(text) as unknown
    if (typeof value !== 'object' || value === null) return null
    const { left, right } = value as Record<string, unknown>
    return typeof left === 'number' && typeof right === 'number' ? { left, right } : null
  } catch {
    // A window that says nothing readable has said no strips.
    return null
  }
}
