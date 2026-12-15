/**
 * A story's keys played into its page as a person would type them (`Story.keys`): `wait` gives
 * the page its next frames (what a press opened, a host's answer), `=text` types the text into
 * the field that has the focus, else the screen's search field (a phone leaves the chats' search
 * unfocused, so no keyboard rises), else the composer's; any other token is a key pressed there
 * (`Mod+.` holds Cmd and Ctrl). The text goes through the field's own setter, so React hears an
 * input event. The catalogue plays them on a story drawn alone, so a story that types (a search
 * that finds nothing) shows what it types.
 */

/** A field a story types into: the composer's textarea or a search's input. */
type Field = HTMLTextAreaElement | HTMLInputElement

const isField = (node: Element | null): node is Field =>
  node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement

/** Where a key goes: the focused field, else the screen's search, else the composer. */
function target(): Element | null {
  const focused = document.activeElement
  if (isField(focused)) return focused
  return (
    document.querySelector('input[type="search"]') ??
    document.querySelector('.lx-composer-input') ??
    focused
  )
}

/** Sets a field's text through its prototype's own setter, so React hears the input. */
function setText(field: Field, text: string): void {
  const proto = field instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement
  const descriptor = Object.getOwnPropertyDescriptor(proto.prototype, 'value')
  // The prototype's own setter, called on the field: React's value tracker then sees a change.
  // oxlint-disable-next-line typescript/unbound-method
  descriptor?.set?.call(field, text)
  field.setSelectionRange(text.length, text.length)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** `Mod+.` is the key `.` with Cmd and Ctrl held; any other token is that key alone. */
function keyEvent(token: string): KeyboardEvent {
  const mod = token.startsWith('Mod+')
  return new KeyboardEvent('keydown', {
    key: mod ? token.slice(4) : token,
    metaKey: mod,
    ctrlKey: mod,
    bubbles: true,
    cancelable: true,
  })
}

/** Plays `keys` in order; `pause` is what a `wait` waits for, and runs after every key too. */
export async function playKeys(keys: readonly string[], pause: () => Promise<void>): Promise<void> {
  for (const key of keys) {
    if (key !== 'wait') {
      const field = target()
      if (key.startsWith('=') && isField(field)) setText(field, key.slice(1))
      else field?.dispatchEvent(keyEvent(key))
    }
    // One after another, as typing is: each key's effect is drawn before the next.
    await pause()
  }
}
