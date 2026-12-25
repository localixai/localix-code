/**
 * Real keys: a chord an agent names (`Ctrl+Shift+K`, `PageDown`, `é`) as the debugger's key events,
 * which a page cannot tell from a person's, their default action done by the browser. A key is a US
 * keyboard's. On a Mac an editing chord named with Ctrl (`Ctrl+A`) is done as the Mac's own
 * (`Cmd+A`), with the editing command the system gives the browser for it, which a key event sent
 * this way does not carry by itself.
 */
import type { Send } from './debug.ts'

/** A key as its event says it: what it is, where it sits, its code, and the text it types. */
interface Key {
  readonly key: string
  readonly code: string
  readonly vk: number
  readonly text?: string
}

/** The keys with names: their code on the keyboard is their name but where it is said. */
const NAMED: Readonly<Record<string, Key>> = {
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' },
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  Delete: { key: 'Delete', code: 'Delete', vk: 46 },
  Space: { key: ' ', code: 'Space', vk: 32, text: ' ' },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  Home: { key: 'Home', code: 'Home', vk: 36 },
  End: { key: 'End', code: 'End', vk: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', vk: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', vk: 34 },
  Insert: { key: 'Insert', code: 'Insert', vk: 45 },
}

/** Other names agents and people give them. */
const ALIASES: Readonly<Record<string, string>> = {
  return: 'Enter',
  esc: 'Escape',
  del: 'Delete',
  spacebar: 'Space',
  ' ': 'Space',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  pgup: 'PageUp',
  pgdn: 'PageDown',
}

/** The signs of a US keyboard, by the key that types them, alone and with Shift. */
const SIGNS: readonly (readonly [string, string, number])[] = [
  ['`~', 'Backquote', 192],
  ['-_', 'Minus', 189],
  ['=+', 'Equal', 187],
  ['[{', 'BracketLeft', 219],
  [']}', 'BracketRight', 221],
  ['\\|', 'Backslash', 220],
  [';:', 'Semicolon', 186],
  ['\'"', 'Quote', 222],
  [',<', 'Comma', 188],
  ['.>', 'Period', 190],
  ['/?', 'Slash', 191],
]
const SHIFTED_DIGITS = ')!@#$%^&*('

const MODIFIERS: Readonly<Record<string, number>> = {
  alt: 1,
  option: 1,
  ctrl: 2,
  control: 2,
  meta: 4,
  cmd: 4,
  command: 4,
  shift: 8,
}
const CTRL = 2
const META = 4
const SHIFT = 8

/** The editing commands a Mac gives the browser for a chord with Cmd. */
const EDITING: Readonly<Record<string, string>> = {
  a: 'selectAll',
  c: 'copy',
  x: 'cut',
  z: 'undo',
}

/** What a character is on a US keyboard; one it has no key for is typed as its text alone. */
function characterKey(ch: string): Key {
  if (/^[a-z]$/i.test(ch))
    return { key: ch, code: `Key${ch.toUpperCase()}`, vk: ch.toUpperCase().charCodeAt(0), text: ch }
  if (/^\d$/.test(ch)) return { key: ch, code: `Digit${ch}`, vk: ch.charCodeAt(0), text: ch }
  if (ch === ' ') return { key: ' ', code: 'Space', vk: 32, text: ' ' }
  const digit = SHIFTED_DIGITS.indexOf(ch)
  if (digit >= 0) return { key: ch, code: `Digit${digit}`, vk: 48 + digit, text: ch }
  const sign = SIGNS.find(([signs]) => signs.includes(ch))
  return { key: ch, code: sign?.[1] ?? '', vk: sign?.[2] ?? 0, text: ch }
}

/** The key `name` names, or an error that says it is none. */
function keyOf(name: string): Key {
  const named = Object.keys(NAMED).find((one) => one.toLowerCase() === name.toLowerCase())
  const known = NAMED[named ?? ALIASES[name.toLowerCase()] ?? '']
  if (known !== undefined) return known
  const f = /^f(\d{1,2})$/i.exec(name)
  if (f !== null) return { key: `F${f[1]}`, code: `F${f[1]}`, vk: 111 + Number(f[1]) }
  if (Array.from(name).length === 1) return characterKey(name)
  throw new Error(`there is no key "${name}": a key is Enter, Tab, ArrowDown, a, Ctrl+A`)
}

/** A chord read: its key and its modifiers' mask. */
interface Chord {
  readonly key: Key
  readonly modifiers: number
}

/** `Ctrl+Shift+K` read into its key and modifiers; a lone `+` is the plus key. */
export function chordOf(text: string, mac: boolean): Chord {
  if (text === ' ') return { key: keyOf('Space'), modifiers: 0 }
  const parts = text.trim().split('+')
  const last = parts.pop() ?? ''
  const name = last === '' ? '+' : last.trim()
  let modifiers = 0
  for (const part of parts.filter((one) => one !== '')) {
    const mask = MODIFIERS[part.trim().toLowerCase()]
    if (mask === undefined)
      throw new Error(`"${part}" holds no key down: Ctrl, Cmd, Alt or Shift do`)
    modifiers |= mask
  }
  if (mac && modifiers === CTRL && EDITING[name.toLowerCase()] !== undefined) modifiers = META
  return { key: keyOf(name), modifiers }
}

/** What a keyboard types a key at a time: one line of plain characters, short enough. */
export const KEYED = /^[\x20-\x7e]{1,80}$/

/** Whether a chord pastes: with Ctrl or Cmd and V, however else it is held, or with Shift and Insert. */
const pastes = ({ key, modifiers }: Chord): boolean =>
  key.code === 'KeyV' ? (modifiers & (CTRL | META)) !== 0 : key.key === 'Insert' && modifiers !== 0

/** Presses one chord: down, its default action, up. One that pastes is refused: it would give the
 *  page what the person last copied, a password it may be, with no question. */
export async function pressChord(send: Send, text: string, mac: boolean): Promise<void> {
  const chord = chordOf(text, mac)
  if (pastes(chord))
    throw new Error(
      `"${text}" would paste the person's own clipboard into the page: put text in with \`type\` or \`fill\``,
    )
  const { key, modifiers } = chord
  const held = (modifiers & (CTRL | META)) !== 0
  // With Shift a letter is a capital, as the keyboard has it.
  const shifted = (modifiers & SHIFT) !== 0 && /^[a-z]$/.test(key.key)
  const said = shifted ? key.key.toUpperCase() : key.key
  const typed = held || key.text === undefined ? undefined : shifted ? said : key.text
  const command = held ? EDITING[key.key.toLowerCase()] : undefined
  const event = { modifiers, key: said, code: key.code, windowsVirtualKeyCode: key.vk }
  await send('Input.dispatchKeyEvent', {
    ...event,
    type: typed === undefined ? 'rawKeyDown' : 'keyDown',
    ...(typed === undefined ? {} : { text: typed, unmodifiedText: typed }),
    ...(command === undefined ? {} : { commands: [command] }),
  })
  await send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
}

/** Types `text` where the focus is: a key a character, as a page that reads keys needs, or all of
 *  it at once, as an editor takes a paste. */
export async function typeText(send: Send, text: string, keyed: boolean): Promise<void> {
  if (!keyed) {
    await send('Input.insertText', { text })
    return
  }
  // Sent one after another without waiting for each: the browser takes them in this order.
  const sent: Promise<unknown>[] = []
  for (const ch of text) {
    const { key, code, vk } = characterKey(ch)
    const event = { key, code, windowsVirtualKeyCode: vk }
    sent.push(
      send('Input.dispatchKeyEvent', { ...event, type: 'keyDown', text: ch, unmodifiedText: ch }),
      send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' }),
    )
  }
  await Promise.all(sent)
}
