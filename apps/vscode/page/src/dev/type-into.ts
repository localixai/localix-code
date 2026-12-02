/**
 * Types text into the composer the way a person would, for the dev page's `type=` query: the
 * field's value is set through the native setter so React hears an input event, with the caret
 * at the end, so a popup opens as it would for typing.
 */
export function typeInto(text: string): void {
  const field = document.querySelector<HTMLTextAreaElement>('.lx-composer-input')
  if (!field) return
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')
  field.focus()
  // The prototype's own setter, called on the field: React's value tracker then sees a change.
  // oxlint-disable-next-line typescript/unbound-method
  descriptor?.set?.call(field, text)
  field.setSelectionRange(text.length, text.length)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** How long a `wait` in the dev page's `keys=` query pauses: one host answer arrives meanwhile. */
const WAIT_MS = 500

/** A typed field: the composer's textarea or a picker's search input. */
type Field = HTMLTextAreaElement | HTMLInputElement

/** Sets a field's text through its prototype's own setter, so React hears the input. */
function setText(field: Field, text: string): void {
  const proto = field instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement
  const descriptor = Object.getOwnPropertyDescriptor(proto.prototype, 'value')
  // oxlint-disable-next-line typescript/unbound-method
  descriptor?.set?.call(field, text)
  field.setSelectionRange(text.length, text.length)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** Where a key goes: the focused element (a picker's search field), else the composer. */
function target(): Element | null {
  const focused = document.activeElement
  if (focused && focused !== document.body) return focused
  return document.querySelector('.lx-composer-input')
}

/** `Mod+.` → key `.` with Cmd and Ctrl held; anything else as it is. */
function keyEvent(token: string): KeyboardEvent {
  const mod = token.startsWith('Mod+')
  const key = mod ? token.slice(4) : token
  return new KeyboardEvent('keydown', {
    key,
    metaKey: mod,
    ctrlKey: mod,
    bubbles: true,
    cancelable: true,
  })
}

/**
 * Presses keys, one after another, for the dev page's `keys=` query, in the focused field (the
 * composer, or a picker's search once it is open): `wait` pauses so an answer can arrive,
 * `Mod+.` holds Cmd and Ctrl, and `=text` types the text into the focused field.
 */
export function pressKeys(keys: readonly string[]): void {
  const [key, ...rest] = keys
  if (key === undefined) return
  if (key === 'wait') {
    setTimeout(() => pressKeys(rest), WAIT_MS)
    return
  }
  const field = target()
  if (
    key.startsWith('=') &&
    (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
  ) {
    setText(field, key.slice(1))
  } else {
    field?.dispatchEvent(keyEvent(key))
  }
  setTimeout(() => pressKeys(rest), 30)
}
