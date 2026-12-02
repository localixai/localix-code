/**
 * The composer popup's keys as a pure step, as the editor's suggest widget takes them: ↑ and ↓
 * move the active row and wrap, PageUp and PageDown move a page, Home and End jump, Enter or Tab
 * accepts, Escape closes. The field keeps the focus, so a key the popup does
 * not use (null) goes on to the field: Shift+Enter still breaks a line, a modified key still
 * reaches the editor's shortcuts.
 */

export type PopupStep =
  | { readonly type: 'move'; readonly active: number }
  | { readonly type: 'accept'; readonly index: number }
  | { readonly type: 'close' }

export interface PopupKey {
  readonly key: string
  readonly shift: boolean
  /** Alt, Ctrl or Cmd held, or an input method composing. */
  readonly other: boolean
}

const wrap = (index: number, count: number): number => (index + count) % count
const clamp = (index: number, count: number): number => Math.max(0, Math.min(count - 1, index))

/** How many rows the list shows at once; PageUp and PageDown move by one page less a row. */
export const VISIBLE_ROWS = 12
const PAGE = VISIBLE_ROWS - 1

type Rule = (active: number, count: number) => PopupStep

const RULES: Readonly<Record<string, Rule>> = {
  ArrowDown: (active, count) => ({ type: 'move', active: wrap(active + 1, count) }),
  ArrowUp: (active, count) => ({ type: 'move', active: wrap(active - 1, count) }),
  Home: () => ({ type: 'move', active: 0 }),
  End: (_, count) => ({ type: 'move', active: count - 1 }),
  PageDown: (active, count) => ({ type: 'move', active: clamp(active + PAGE, count) }),
  PageUp: (active, count) => ({ type: 'move', active: clamp(active - PAGE, count) }),
  Enter: (active) => ({ type: 'accept', index: active }),
  Tab: (active) => ({ type: 'accept', index: active }),
}

/** What a key does to a popup of `count` rows with row `active` active; null leaves it be. */
export function popupStep(press: PopupKey, active: number, count: number): PopupStep | null {
  if (press.other) return null
  if (press.key === 'Escape') return { type: 'close' }
  if (count === 0 || press.shift) return null
  const rule = RULES[press.key]
  return rule ? rule(Math.min(active, count - 1), count) : null
}
