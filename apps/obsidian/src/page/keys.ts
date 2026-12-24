/**
 * The keys of Obsidian's own commands, pressed while the keyboard is in the chat: a frame keeps
 * what is typed in it, so a combination the page did not take is pressed again in the window
 * around it, and is the page's no more once a command there took it. Plain typing and the keys
 * that edit text stay in the page.
 */

type Pressed = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'isComposing' | 'defaultPrevented'
>

/** What a text field does itself with the platform's modifier. */
const EDITS = new Set(['a', 'c', 'v', 'x', 'y', 'z', 'backspace', 'delete', 'enter', 'home', 'end'])
const FUNCTION_KEY = /^F\d{1,2}$/

export function isCommand(event: Pressed): boolean {
  if (event.defaultPrevented || event.isComposing) return false
  if (FUNCTION_KEY.test(event.key)) return true
  // Alt alone types a character on a Mac.
  if (!event.metaKey && !event.ctrlKey) return false
  const key = event.key.toLowerCase()
  return key.length > 0 && !EDITS.has(key) && !key.startsWith('arrow')
}

/** Presses `event` again in `around`; whether something there took it. */
function pressAgain(event: KeyboardEvent, around: Document): boolean {
  const { key, code, metaKey, ctrlKey, altKey, shiftKey, repeat } = event
  const init = { key, code, metaKey, ctrlKey, altKey, shiftKey, repeat }
  return !around.body.dispatchEvent(
    new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }),
  )
}

export function passCommands(around: Document): void {
  window.addEventListener('keydown', (event) => {
    if (isCommand(event) && pressAgain(event, around)) event.preventDefault()
  })
}
