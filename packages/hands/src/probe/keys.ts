/**
 * Keys: a chord such as "Ctrl+A" pressed on the focused element, with what a key does in a field
 * (typing, erasing, selecting all), and a sequence of them a game can take one at a time.
 */
import { begin } from './network'
import { inputIs, type Loose, visible } from './seen'
import { part } from './start'

// Keys: a chord such as "ArrowUp", "Enter", "Ctrl+A" or "a" becomes
// keydown (and keypress for a character) then keyup on the focused element, carrying `key`,
// `code` and the legacy `keyCode`/`which` that games read. Synthetic keys run no default action,
// so they are done here: Tab moves focus, Enter submits a form, and in a field a character is
// typed at the caret, Backspace and Delete erase, Ctrl+A selects all (as `input` events the
// page hears), unless the page's own handler cancelled the key.
const NAMED_KEYS: { readonly [name: string]: string | undefined } = {
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  space: ' ',
  spacebar: ' ',
  backspace: 'Backspace',
  delete: 'Delete',
  del: 'Delete',
  arrowup: 'ArrowUp',
  up: 'ArrowUp',
  arrowdown: 'ArrowDown',
  down: 'ArrowDown',
  arrowleft: 'ArrowLeft',
  left: 'ArrowLeft',
  arrowright: 'ArrowRight',
  right: 'ArrowRight',
  home: 'Home',
  end: 'End',
  pageup: 'PageUp',
  pagedown: 'PageDown',
}
const KEY_CODES: { readonly [key: string]: number | undefined } = {
  Enter: 13,
  Tab: 9,
  Escape: 27,
  ' ': 32,
  Backspace: 8,
  Delete: 46,
  ArrowUp: 38,
  ArrowDown: 40,
  ArrowLeft: 37,
  ArrowRight: 39,
  Home: 36,
  End: 35,
  PageUp: 33,
  PageDown: 34,
}
export const physicalCode = (key: string): string => {
  if (/^[a-z]$/i.test(key)) return `Key${key.toUpperCase()}`
  if (/^[0-9]$/.test(key)) return `Digit${key}`
  if (key === ' ') return 'Space'
  return key.length > 1 ? key : ''
}

function chord(text: unknown) {
  const raw = String(text)
  // A lone space is the space key, not blank to be trimmed away.
  const parts =
    raw === ' '
      ? [' ']
      : raw
          .trim()
          .split('+')
          .map((p) => p.trim())
  let key = parts.pop() || (raw.endsWith('+') ? '+' : '')
  const mods = new Set(parts.map((m) => m.toLowerCase()))
  key = NAMED_KEYS[key.toLowerCase()] ?? key
  return {
    key,
    code: physicalCode(key),
    bubbles: true,
    cancelable: true,
    composed: true,
    ctrlKey: mods.has('ctrl') || mods.has('control'),
    metaKey: mods.has('meta') || mods.has('cmd'),
    altKey: mods.has('alt'),
    shiftKey: mods.has('shift'),
  }
}

// A field that takes typing: a text-like input, a textarea, an editable element.
const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel', 'password', 'number'])
const editable = (el: Loose | null): boolean | undefined =>
  !!el &&
  !el.disabled &&
  !el.readOnly &&
  (el.isContentEditable ||
    el.tagName === 'TEXTAREA' ||
    (el.tagName === 'INPUT' && TEXT_TYPES.has(`${el.type}`)))

// The window's selection: a window shown in a browsing context always has one.
const selection = (): Selection => {
  const sel = getSelection()
  if (!sel) throw new Error('the window has no selection')
  return sel
}

// The edit in an editable element, at the window's selection (put at its end when it is not in
// the element): what the key removes, then what it types.
function editRich(el: Loose, inputType: string, data: string | null): void {
  const sel = selection()
  if (!sel.rangeCount || !el.contains(sel.anchorNode)) {
    sel.selectAllChildren(el)
    sel.collapseToEnd()
  }
  const range = sel.getRangeAt(0)
  if (range.collapsed && inputType !== 'insertText') {
    sel.modify(
      'extend',
      inputType === 'deleteContentBackward' ? 'backward' : 'forward',
      'character',
    )
  }
  const r = sel.getRangeAt(0)
  r.deleteContents()
  if (data) {
    const node = document.createTextNode(data)
    r.insertNode(node)
    sel.collapse(node, node.length)
  }
}

// Where a field's selection is, or its end where it has none (a number input).
function caretOf(el: Loose, length: number): { start: number; end: number } {
  try {
    const start = el.selectionStart
    if (start !== null && start !== undefined) return { start, end: el.selectionEnd ?? start }
  } catch {
    // A field of a type with no selection: it is edited at its end.
  }
  return { start: length, end: length }
}

// The edit in an input or a text area, which `editable` let through: at its caret, through the
// element's own setter, which a framework's controlled field watches.
function editField(el: Loose, inputType: string, data: string | null): void {
  const was = el.value ?? ''
  let { start, end } = caretOf(el, was.length)
  if (start === end && inputType === 'deleteContentBackward') start = Math.max(0, start - 1)
  if (start === end && inputType === 'deleteContentForward') end = Math.min(was.length, end + 1)
  const value = was.slice(0, start) + (data ?? '') + was.slice(end)
  const setter = part(Object.getPrototypeOf(el), 'value', 'set')
  if (setter) setter(el, value)
  else el.value = value
  const caret = start + (data ?? '').length
  try {
    el.setSelectionRange?.(caret, caret)
  } catch {
    // A field of a type with no selection keeps its caret at its end.
  }
}

// One edit at the caret of a field, the way typing makes it: `beforeinput` (which the page may
// cancel), the change, then `input`. Done on the field itself, not through the window's
// selection, so it works while the window is not the focused one.
function edit(el: Loose, inputType: string, data: string | null = null): void {
  const before = new InputEvent('beforeinput', {
    inputType,
    data,
    bubbles: true,
    cancelable: true,
    composed: true,
  })
  if (!el.dispatchEvent(before)) return
  if (el.isContentEditable) editRich(el, inputType, data)
  else editField(el, inputType, data)
  el.dispatchEvent(new InputEvent('input', { inputType, data, bubbles: true, composed: true }))
}

/** A chord as a key event takes it. */
type Chord = ReturnType<typeof chord>

// The focused element the keys go to, else the body.
const focused = (): Loose =>
  document.activeElement && document.activeElement !== document.documentElement
    ? document.activeElement
    : document.body

// What a key does in a field the page let it reach: types a character, erases, selects all.
function inField(target: Loose, init: Chord, typed: boolean): void {
  if (typed && !init.altKey) edit(target, 'insertText', init.key)
  else if (init.key === 'Backspace') edit(target, 'deleteContentBackward')
  else if (init.key === 'Delete') edit(target, 'deleteContentForward')
  else if ((init.ctrlKey || init.metaKey) && init.key.toLowerCase() === 'a') {
    if (target.select) target.select()
    else selection().selectAllChildren(target)
  }
}

// Enter in a text area or an editable element is a line break, and on a plain button no submit.
const plainFor = (target: Loose): boolean =>
  target.tagName === 'TEXTAREA' ||
  !!target.isContentEditable ||
  (target.tagName === 'BUTTON' && !inputIs(target, 'submit')) ||
  (target.tagName === 'INPUT' && inputIs(target, 'button', 'reset'))

// Tab: the focus to the next element in the Tab key's order, or the one before (`back`).
function tabFrom(target: Loose, back: boolean): void {
  const order = [
    ...document.querySelectorAll<Loose>('a[href],button,input,select,textarea,[tabindex]'),
  ].filter((e) => (e.tabIndex ?? -1) >= 0 && !e.disabled && visible(e))
  const at = order.indexOf(target)
  order[at + (back ? -1 : 1)]?.focus?.()
}

function press(text: unknown): void {
  const init = chord(text)
  const legacy =
    KEY_CODES[init.key] ?? (init.key.length === 1 ? init.key.toUpperCase().charCodeAt(0) : 0)
  const target = focused()
  const fire = (type: string) => {
    const event = new KeyboardEvent(type, init)
    Object.defineProperty(event, 'keyCode', { get: () => legacy })
    Object.defineProperty(event, 'which', { get: () => legacy })
    return target.dispatchEvent(event)
  }
  const proceed = fire('keydown')
  const character = init.key.length === 1 && !init.ctrlKey && !init.metaKey
  const typed = proceed && character && fire('keypress')
  if (proceed && editable(target)) inField(target, init, typed)
  fire('keyup')
  if (proceed && init.key === 'Enter' && target.form && !plainFor(target))
    target.form.requestSubmit()
  if (proceed && init.key === 'Tab') tabFrom(target, init.shiftKey)
}

/** The keys to press, and how long to wait between two of them. */
export interface KeysArgs {
  readonly keys?: readonly unknown[]
  readonly delay?: number
}

// A sequence of keys, `delay` ms apart so a game's animation can take each one.
export async function keys(args: KeysArgs): Promise<{ pressed: number }> {
  begin()
  const list = (args.keys || []).slice(0, 500)
  for (const [i, key] of list.entries()) {
    press(key)
    if (i < list.length - 1) await new Promise((r) => setTimeout(r, args.delay ?? 60))
  }
  return { pressed: list.length }
}
