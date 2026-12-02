//! How the composer's foot row fits the width it has. Each item of the row's middle (the mode,
//! the model, a tag for each boolean that is on) has forms: its full face, a compact one, its
//! glyph alone, or hidden. When the row runs out of room the items fold step by step in a fixed
//! order, so a label is never cut mid-word; only past the last step is the model's name cut at
//! its end, by the style. Pure: the widths are measured by the page (`foot.tsx`).

/** A form an item can take. */
export type Form = 'full' | 'compact' | 'icon' | 'hidden'

/** The forms an item can take, widest first. `hidden` takes no room and no gap. */
export const FORMS: readonly Form[] = ['full', 'compact', 'icon', 'hidden']

/** An item's width in each form it has: its full face always. */
export interface Widths {
  readonly full: number
  readonly compact?: number
  readonly icon?: number
}

/** A step of the fold: item `index` takes `form`. */
export interface Step {
  readonly index: number
  readonly form: Form
}

/** What the foot row holds: a mode, a model, and how many tags. */
export interface Row {
  readonly mode: boolean
  readonly model: boolean
  readonly tags: number
}

/**
 * The form of each item, left to right: the steps are taken in order until the shown widths and
 * the gaps between them fit `room`. When every step is taken and it still does not fit, the row
 * leaves the rest to the model's name, which the style cuts at its end.
 */
export function fitRow(items: readonly Widths[], steps: readonly Step[], room: number, gap: number): Form[] {
  const forms = items.map((): Form => 'full')
  const width = () => {
    const shown = forms.flatMap((form, index) => form === 'hidden' ? [] : [items[index]?.[form] ?? 0])
    return shown.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, shown.length - 1)
  }
  for (const step of steps) {
    if (width() <= room) return forms
    forms[step.index] = step.form
  }
  return forms
}

/**
 * The fold order of a row laid out as [mode?, model?, ...tags]: the tags go first, the rightmost
 * first; then the model drops its reasoning word; then the mode shows its glyph alone. The model
 * never folds to a glyph: past its last step its name is cut, its mark kept.
 */
export function foldSteps({ mode, model, tags }: Row): Step[] {
  const first = Number(mode) + Number(model)
  const steps: Step[] = []
  for (let n = first + tags - 1; n >= first; n--) steps.push({ index: n, form: 'hidden' })
  if (model) steps.push({ index: mode ? 1 : 0, form: 'compact' })
  if (mode) steps.push({ index: 0, form: 'icon' })
  return steps
}
