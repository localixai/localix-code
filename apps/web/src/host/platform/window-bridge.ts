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
  readonly toBack?: () => void
  readonly takeBack?: () => void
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

export const windowLight = (light: boolean): void => bridge()?.setLight?.(light)

export const windowToBack = (): void => bridge()?.toBack?.()

/** Tells the window the page takes Back from now on; false where it has no bridge for it. */
export function windowTakeBack(): boolean {
  const window = bridge()
  if (window?.takeBack === undefined) return false
  window.takeBack()
  return true
}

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
