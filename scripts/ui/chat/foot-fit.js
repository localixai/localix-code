//! How the composer's foot row fits the width it has. Each item of the row's middle (the mode,
//! the model, a tag for each boolean that is on) has forms: its full face, a compact one, its
//! glyph alone, or hidden. When the row runs out of room the items fold step by step in a fixed
//! order, so a label is never cut mid-word; only past the last step is the model's name cut at
//! its end, by the style. Pure: the widths are measured by the page (`foot.jsx`).

/** The forms an item can take, widest first. `hidden` takes no room and no gap. */
export const FORMS = ['full', 'compact', 'icon', 'hidden']

/**
 * The form of each item, left to right: the steps are taken in order until the shown widths and
 * the gaps between them fit `room`. When every step is taken and it still does not fit, the row
 * leaves the rest to the model's name, which the style cuts at its end.
 * @param {{full: number, compact?: number, icon?: number}[]} items each item's width per form
 * @param {{index: number, form: string}[]} steps
 */
export function fitRow(items, steps, room, gap) {
  const forms = items.map(() => 'full')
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
 * @param {{mode: boolean, model: boolean, tags: number}} row
 */
export function foldSteps({ mode, model, tags }) {
  const first = Number(mode) + Number(model)
  const steps = []
  for (let n = first + tags - 1; n >= first; n--) steps.push({ index: n, form: 'hidden' })
  if (model) steps.push({ index: mode ? 1 : 0, form: 'compact' })
  if (mode) steps.push({ index: 0, form: 'icon' })
  return steps
}
