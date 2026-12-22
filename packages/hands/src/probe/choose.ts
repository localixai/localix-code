/**
 * An option picked in a dropdown of the browser's own (a `<select>`): by its value, by its label as
 * the outline shows it, or by the only label that says it. A dropdown a page drew itself is told
 * apart, since its options are controls to press like any other (`pick.ts`).
 */
import { optionsOf } from './controls'
import type { Loose } from './seen'

/** A dropdown the page drew itself: whether its options show, and whether it is typed into. */
interface Drawn {
  readonly open: boolean
  readonly typed: boolean
}

/** What an action answers: done, for a choice already made that nothing changed, and for a
 *  dropdown of the page's own what it is, nothing chosen. */
export interface Done {
  readonly ok: true
  readonly unchanged?: true
  readonly drawn?: Drawn
}

export const OK: Done = { ok: true }

// How the outline shows an option: its label, else its text.
const optionLabel = (o: HTMLOptionElement): string => (o.label || o.text).trim()

// The one option `wanted` names by its label: exactly, else in another case, else the only one
// that has it among its words.
function labelled(choices: readonly HTMLOptionElement[], wanted: string) {
  const lower = wanted.trim().toLowerCase()
  const same = (one: HTMLOptionElement) => optionLabel(one).toLowerCase() === lower
  const found = choices.find((one) => optionLabel(one) === wanted.trim()) ?? choices.find(same)
  if (found !== undefined || lower === '') return found
  const holding = choices.filter((one) => optionLabel(one).toLowerCase().includes(lower))
  return holding.length === 1 ? holding[0] : undefined
}

// A dropdown of the page's own: a combobox, or a button that opens a list or a menu.
const drawnBy = (e: Loose): Drawn | null => {
  const role = e.getAttribute('role')
  const opens = e.getAttribute('aria-haspopup') ?? e.getAttribute('aria-expanded')
  if (
    role !== 'combobox' &&
    role !== 'listbox' &&
    opens === null &&
    e.getAttribute('list') === null
  )
    return null
  return {
    open: role === 'listbox' || e.getAttribute('aria-expanded') === 'true',
    typed: /^(INPUT|TEXTAREA)$/.test(e.tagName) && e.readOnly !== true,
  }
}

export function choose(e: Loose, wanted: string): Done {
  if (e.tagName !== 'SELECT') {
    const drawn = drawnBy(e)
    if (drawn) return { ok: true, drawn }
    throw new Error('it opens no list to pick from: click it, and see what it shows')
  }
  const choices = optionsOf(e).filter((o) => !o.disabled)
  const option = choices.find((o) => o.value === wanted) ?? labelled(choices, wanted)
  if (!option) {
    const names = choices
      .slice(0, 20)
      .map((o) => (optionLabel(o) === o.value ? o.value : `${o.value} (${optionLabel(o)})`))
    throw new Error(
      `no option "${wanted.slice(0, 80)}" in this dropdown; its options are: ${names.join(', ') || 'none'}`,
    )
  }
  // Picking the option already chosen fires nothing in a browser; pages rely on that.
  if (option.selected) return { ok: true, unchanged: true }
  e.focus?.({ preventScroll: true })
  e.value = option.value
  e.dispatchEvent(new Event('input', { bubbles: true }))
  e.dispatchEvent(new Event('change', { bubbles: true }))
  return OK
}
