/**
 * The model picker's keys, while the focus stays in its search field: the list and the rail are
 * two zones. In the list ↑↓ move the row, Enter picks, ← at the field's start or Tab goes to the
 * rail; on the rail ↑↓ change the tab, → Enter or Shift-Tab go back to the list, and Tab goes on,
 * by the browser's own step, to what stands under them (the agent's options). With nothing there to
 * step to (a search, an agent with no options) Tab and Shift-Tab go round the two zones. Escape
 * closes from either. Anything else (typing, ← inside the text) is the field's. Pure.
 */

const ZONES = ['list', 'rail'] as const
type Zone = (typeof ZONES)[number]

export interface PickerFocus {
  readonly zone: Zone
  /** The rail's tab, by index. */
  readonly tab: number
  /** The list's row, by index into the models in reading order. */
  readonly row: number
}

const PICKER_KEYS = ['up', 'down', 'left', 'right', 'tab', 'back', 'enter', 'escape'] as const
export type PickerKey = (typeof PICKER_KEYS)[number]

export interface KeyRoom {
  readonly tabs: number
  readonly rows: number
  /** The search field's caret is at its start with nothing selected. */
  readonly caretAtStart: boolean
  /** The picker has something past the field for Tab to step to. */
  readonly beyond: boolean
}

/** `tab`: the rail's tab changed, so the list shows another harness. */
const ACTS = ['pick', 'close', 'tab'] as const
export type Act = (typeof ACTS)[number]

export interface KeyOutcome {
  readonly focus: PickerFocus
  readonly act: Act | null
}

const clamp = (value: number, count: number): number => Math.max(0, Math.min(count - 1, value))

type Step = (focus: PickerFocus, room: KeyRoom) => KeyOutcome | null

const stay = (focus: PickerFocus, act: Act | null = null): KeyOutcome => ({ focus, act })
const close: Step = (focus) => stay(focus, 'close')
const toRail: Step = (focus) => stay({ ...focus, zone: 'rail' })
const toList: Step = (focus) => stay({ ...focus, zone: 'list' })
/** Tab leaves the field where the picker has more to step to; else it goes round, to `zone`. */
const leaveOr =
  (zone: Step): Step =>
  (focus, room) =>
    room.beyond ? null : zone(focus, room)
const tabBy =
  (by: number): Step =>
  (focus, room) => {
    const tab = clamp(focus.tab + by, room.tabs)
    return tab === focus.tab ? stay(focus) : stay({ ...focus, tab, row: 0 }, 'tab')
  }
const rowBy =
  (by: number): Step =>
  (focus, room) =>
    room.rows === 0 ? stay(focus) : stay({ ...focus, row: clamp(focus.row + by, room.rows) })

const STEPS: { readonly [Z in Zone]: { readonly [K in PickerKey]: Step } } = {
  list: {
    up: rowBy(-1),
    down: rowBy(1),
    left: (focus, room) => (room.caretAtStart ? toRail(focus, room) : null),
    right: () => null,
    tab: toRail,
    back: leaveOr(toRail),
    enter: (focus, room) => (room.rows > 0 ? stay(focus, 'pick') : stay(focus)),
    escape: close,
  },
  rail: {
    up: tabBy(-1),
    down: tabBy(1),
    left: (focus) => stay(focus),
    right: toList,
    tab: leaveOr(toList),
    back: toList,
    enter: toList,
    escape: close,
  },
}

/** What a key does at `focus`; null when the search field should have it. */
export function pickerKey(focus: PickerFocus, key: PickerKey, room: KeyRoom): KeyOutcome | null {
  return STEPS[focus.zone][key](focus, room)
}

const NAMES: Readonly<Record<string, PickerKey>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Tab: 'tab',
  Enter: 'enter',
  Escape: 'escape',
}

/** A keyboard event's key as the picker names it; null for the ones it leaves alone. */
export function keyName(event: {
  readonly key: string
  readonly shiftKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
  readonly ctrlKey: boolean
  readonly isComposing: boolean
}): PickerKey | null {
  if (event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return null
  if (event.key === 'Tab' && event.shiftKey) return 'back'
  return NAMES[event.key] ?? null
}
