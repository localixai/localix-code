/**
 * The palette's own keys, beside the list's (`list-keys.ts`: ↑ ↓ move, ↵ opens): ⌥← ⌥→ change the
 * scope along its row, wrapping; Escape clears what is typed, and on an empty field closes.
 */

/** What a key press says, as far as the palette reads it. */
export interface PalettePress {
  readonly key: string
  readonly altKey: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly shiftKey: boolean
  readonly isComposing: boolean
}

/** What the palette does with a key; null leaves it to the list and the field. */
export type PaletteKey = 'next-scope' | 'last-scope' | 'clear' | 'close'

/** The scope ⌥ with an arrow moves to. */
const SCOPE_STEPS: Readonly<Record<string, PaletteKey>> = {
  ArrowRight: 'next-scope',
  ArrowLeft: 'last-scope',
}

export function paletteKeyOf(press: PalettePress, typed: boolean): PaletteKey | null {
  if (press.isComposing) return null
  const step = SCOPE_STEPS[press.key]
  if (step !== undefined && press.altKey && !press.metaKey && !press.ctrlKey && !press.shiftKey)
    return step
  if (press.key !== 'Escape' || press.altKey || press.metaKey || press.ctrlKey) return null
  return typed ? 'clear' : 'close'
}

/** The scope `by` steps from `scope` along `scopes`, wrapping at either end. */
export function stepScope<S extends string>(scopes: readonly S[], scope: S, by: 1 | -1): S {
  const at = Math.max(0, scopes.indexOf(scope))
  return scopes[(at + by + scopes.length) % scopes.length] ?? scope
}
