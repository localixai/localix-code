/**
 * How the composer's option row fits the width it has, the way the editor's own chat lays out
 * its toolbar: each item has forms (its full value, a compact one, its glyph alone, or hidden for
 * a tag), and when the row runs out of room the items fold step by step in a fixed order. A label
 * is never cut mid-word. Pure: the widths are measured by the page (`use-toolbar-fit.ts`).
 */

const FORMS = ['full', 'compact', 'icon', 'hidden'] as const
export type Form = (typeof FORMS)[number]

/** One item's width in each form, in pixels; `hidden` takes no room and no gap. */
export type FormWidths = { readonly [F in Form]: number }

/** One step of folding: item `index` takes `form`. */
export interface FoldStep {
  readonly index: number
  readonly form: Form
}

/**
 * The form of each item, left to right: the steps are taken in order until the visible widths and
 * the gaps between them fit `room`. When every step is taken and it still does not fit, the row
 * clips the rest.
 */
export function fitRow(
  items: readonly FormWidths[],
  steps: readonly FoldStep[],
  room: number,
  gap: number,
): Form[] {
  const forms: Form[] = items.map(() => 'full')
  const width = () => {
    const shown = forms.flatMap((form, index) =>
      form === 'hidden' ? [] : [items[index]?.[form] ?? 0],
    )
    return shown.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, shown.length - 1)
  }
  for (const step of steps) {
    if (width() <= room) return forms
    forms[step.index] = step.form
  }
  return forms
}

/** What the option row holds, laid out as [mode?, model?, ...tags, plan?]. */
export interface RowItems {
  readonly mode: boolean
  readonly model: boolean
  readonly tags: number
  /** The plan's usage chip at the row's right end. */
  readonly plan: boolean
}

/**
 * How the option row folds: the plan's usage chip goes first, then the tags, the rightmost
 * first; then the model drops its effort; then the mode becomes its glyph. The model never folds
 * to a glyph: past its last step its name is cut at the end, its mark kept.
 */
export function foldSteps(row: RowItems): FoldStep[] {
  const mode = row.mode ? 0 : -1
  const model = row.model ? (row.mode ? 1 : 0) : -1
  const first = Number(row.mode) + Number(row.model)
  const steps: FoldStep[] = []
  if (row.plan) steps.push({ index: first + row.tags, form: 'hidden' })
  for (let n = first + row.tags - 1; n >= first; n--) steps.push({ index: n, form: 'hidden' })
  if (model >= 0) steps.push({ index: model, form: 'compact' })
  if (mode >= 0) steps.push({ index: mode, form: 'icon' })
  return steps
}

const PARENTHESES = /\s*[([].*?[)\]]\s*/g
/** What follows a ` · ` or ` - ` in a name: a provider, a note. */
const TAIL = /\s+[·|–—-]\s+.*$/

const wordsOf = (name: string): string[] =>
  name.replace(PARENTHESES, ' ').replace(TAIL, '').trim().split(/\s+/).filter(Boolean)

/** Any other value in fewer words: without parentheses, its first word. */
export function compactValue(name: string): string {
  return wordsOf(name)[0] ?? name
}
