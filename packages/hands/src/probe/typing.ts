/**
 * Filling a field: what kind it is and how it takes a value. A field of the browser's own (a date,
 * a range, a colour) has its value set whole; a box is ticked by a press; text is typed, by the
 * host's real keyboard where it has one (`grab`, then `kept`), else here (`fill`): set at once
 * through the field's own setter, typed again a key at a time where the page rewrote it, and put
 * into an editor the way its own page hears typing.
 */
import { choose, type Done, OK } from './choose'
import { nameOf } from './names'
import { WHOLE } from './formats'
import { physicalCode } from './keys'
import { begin } from './network'
import { nodeOf } from './refind'
import { inputIs, type Loose, viewOf } from './seen'
import { missing, part, textOf } from './start'
import { type ActArgs, pause, usable } from './target'
import { clip, tell } from './told'

// Letters and digits are compared, so a mask's own spaces, dashes and brackets count as kept.
const comparable = (s: unknown): string =>
  String(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
// A value of signs only (`!!!!`) is compared whole: with no letters or digits, any field matches.
const same = (a: unknown, b: unknown): boolean => {
  const x = comparable(a)
  const y = comparable(b)
  return x || y ? x === y : String(a).trim() === String(b).trim()
}
// Key by key only up to this many characters: a long text is a paste, as a person pastes it.
const MAX_KEYED = 200
const KEY_PAUSE = 12
// Inputs that are not typed into: pressed, or (a file) given their file another way.
const NOT_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file'])

/** A text field of whichever window its document is in. */
type Field = HTMLInputElement | HTMLTextAreaElement

// Whether `e` is an input or a text area of its own window: a frame is another realm.
const isField = (e: Element): e is Field => {
  const view = viewOf(e)
  return e instanceof view.HTMLInputElement || e instanceof view.HTMLTextAreaElement
}

function setValue(e: Field, value: string): void {
  const view = viewOf(e)
  const proto =
    e instanceof view.HTMLTextAreaElement ? view.HTMLTextAreaElement : view.HTMLInputElement
  const set = part(proto.prototype, 'value', 'set') ?? missing
  set(e, value)
}

const changed = (e: Field, inputType: string, data: string | null): void => {
  e.dispatchEvent(new (viewOf(e).InputEvent)('input', { bubbles: true, inputType, data }))
}

/** How a field takes what it is filled with. */
type Way = 'choose' | 'tick' | 'whole' | 'text' | 'rich'

const ON = /^(true|on|yes|checked|1)$/i
const OFF = /^(false|off|no|unchecked|0)$/i

// How `e` takes `text`, or an error that says what it is instead of a field.
function wayOf(e: Loose, text: string): Way {
  if (e.tagName === 'SELECT') return 'choose'
  const role = e.getAttribute('role') ?? ''
  if (inputIs(e, 'checkbox', 'radio') || /^(checkbox|switch|radio)$/.test(role)) {
    if (ON.test(text) || OFF.test(text)) return 'tick'
    throw new Error('it is ticked, not typed into: fill it with "true" or "false", or click it')
  }
  if (isField(e)) {
    if (WHOLE[e.type]) return 'whole'
    if (inputIs(e, 'file')) throw new Error('a file field takes a file: `upload` gives it one')
    if (NOT_TEXT.has(e.type)) throw new Error(`this is a ${e.type}, not a field: click it instead`)
    if (e.readOnly)
      throw new Error(
        "the page lets nobody type here (read-only): use the page's own control, often opened by a click on it",
      )
    return 'text'
  }
  if (e.isContentEditable) return 'rich'
  throw new Error(
    'not editable: this is not a text field; fill takes a textbox, a searchbox or a field of the outline',
  )
}

/** A value set whole, as the browser's own field takes it: refused when the field does not. */
function setWhole(e: Field, text: string): void {
  const form = WHOLE[e.type]
  const value = form ? form.read(text) : text
  e.focus({ preventScroll: true })
  setValue(e, value)
  if (value !== '' && e.value === '')
    throw new Error(
      `this ${e.type} field takes ${form?.like ?? 'its own form'}, not "${clip(text, 60)}"`,
    )
  changed(e, 'insertReplacementText', value)
  e.dispatchEvent(new (viewOf(e).Event)('change', { bubbles: true }))
  if (e.value !== value) tell({ kind: 'field', text: `${nameOf(e) || 'a field'} took ${e.value}` })
}

const ticked = (e: Loose): boolean =>
  e.checked === true || e.getAttribute('aria-checked') === 'true'

/** What an editor or a field shows now. */
const shown = (e: Loose): string => (isField(e) ? e.value : (e.innerText ?? ''))

// Everything the field holds selected, so what is typed next takes its place.
function selectAll(e: Loose): void {
  if (isField(e)) {
    try {
      e.select()
    } catch {
      // A field of a type with no selection is emptied instead.
      setValue(e, '')
    }
    return
  }
  const selection = viewOf(e).getSelection()
  selection?.selectAllChildren(e)
}

/** What is left for the host's real keyboard and pointer once a field was made ready. */
interface Grabbed {
  /** The text to type where the focus is now; what was there is selected. */
  readonly text?: string
  /** Whether it goes in as keys, one a character, as a page that reads keys needs. */
  readonly keyed?: boolean
  /** Something is selected, so an empty text is a deletion. */
  readonly held?: boolean
  /** The box is to be pressed: it is not as asked. */
  readonly press?: true
}

// What a keyboard types a key at a time: one line of plain characters, short enough.
const KEYED = /^[\x20-\x7e]{1,80}$/

/** A field made ready for the host's keyboard: set here where it is not typed into, else in
 *  focus with what it holds selected, and what to type. */
export async function grab(args: ActArgs): Promise<Grabbed> {
  begin()
  const text = textOf(args.value ?? '')
  const { e } = await usable(args)
  const way = wayOf(e, text)
  if (way === 'choose') choose(e, text)
  if (way === 'whole' && isField(e)) setWhole(e, text)
  if (way === 'tick' && ticked(e) !== ON.test(text)) return { press: true }
  if (way !== 'text' && way !== 'rich') return {}
  e.focus?.({ preventScroll: true })
  const held = shown(e).trim() !== ''
  if (held) selectAll(e)
  if (way === 'rich' && text.includes('\n') && (await pastedWhole(e, text))) return {}
  return { text, keyed: way === 'text' && KEYED.test(text), held }
}

/** How long an editor may take to learn where the caret is, which some hold back. */
const CARET_MS = 120

// Several lines pasted, and seen to have come: an editor may take a paste and lose it.
async function pastedWhole(e: Loose, text: string): Promise<boolean> {
  await pause(CARET_MS)
  if (!pasted(e, text)) return false
  await pause(30)
  return comparable(shown(e)).includes(comparable(text))
}

/** What the check after typing is asked: the act, and whether the host tries no more. */
export interface KeptArgs extends ActArgs {
  readonly last?: boolean
}

// Whether typing went on in the fields after `e`: a code spread over a box for each digit.
const spread = (e: Loose, text: string): boolean => {
  const now = e.ownerDocument.activeElement
  const has = shown(e)
  return now !== null && now !== e && isField(now) && has !== '' && text.startsWith(has)
}

/** After the keyboard typed: whether the field kept it; told to the agent when it did not and the
 *  host has no other way to try. A field that went away with what was typed (a tag made, a step
 *  passed) has taken it. */
export function kept(args: KeptArgs): { kept: boolean } {
  const e = nodeOf(args.ref)
  const text = textOf(args.value ?? '')
  if (!e?.isConnected || spread(e, text)) return { kept: true }
  if (same(shown(e), text)) {
    e.dispatchEvent(new (viewOf(e).Event)('change', { bubbles: true }))
    return { kept: true }
  }
  if (args.last === true) tellKept(e, text)
  return { kept: false }
}

/** What a field kept of what was typed, told to the agent (never a password's). */
function tellKept(e: Loose, text: string): void {
  const name = nameOf(e) || 'a field'
  tell({
    kind: 'field',
    text: inputIs(e, 'password')
      ? `${name} did not keep the typed value`
      : `${name} kept "${clip(shown(e), 80)}" of the typed "${clip(text, 80)}"`,
  })
}

// Text given to an editor as a paste, which every editor that keeps its own text takes whole, its
// lines as lines. False when the page did not take it.
function pasted(e: Loose, text: string): boolean {
  const view = viewOf(e)
  const clipboardData = new view.DataTransfer()
  clipboardData.setData('text/plain', text)
  const paste = new view.ClipboardEvent('paste', {
    clipboardData,
    bubbles: true,
    cancelable: true,
    composed: true,
  })
  return !e.dispatchEvent(paste)
}

/** `text` put where the caret is, as typing puts it: the editing command the browser itself runs,
 *  which an editor hears as it hears a person. */
const typedIn = (e: Loose, text: string): boolean =>
  text === ''
    ? e.ownerDocument.execCommand('delete')
    : e.ownerDocument.execCommand('insertText', false, text)

/** `text` typed where the focus is, after what is there: into the field or the editor in focus,
 *  in this window or in the frame of this site that has it. */
export function insertText(text: string): void {
  let e: Loose | null = document.activeElement
  while (e?.contentDocument?.activeElement) e = e.contentDocument.activeElement
  if (!e || !(isField(e) || e.isContentEditable))
    throw new Error('nothing that takes typing is in focus: click a field first')
  if (!typedIn(e, text)) throw new Error('the page took none of the text')
}

async function fillRich(e: Loose, text: string): Promise<void> {
  selectAll(e)
  // The editor learns of the selection in a turn of its own.
  await pause(0)
  if (!(text.includes('\n') && (await pastedWhole(e, text))) && !typedIn(e, text)) {
    e.textContent = text
    e.dispatchEvent(
      new (viewOf(e).InputEvent)('input', { bubbles: true, inputType: 'insertText', data: text }),
    )
  }
  await pause(0)
}

async function fillText(e: Field, text: string): Promise<void> {
  setValue(e, text)
  changed(e, 'insertText', text)
  e.dispatchEvent(new (viewOf(e).Event)('change', { bubbles: true }))
  if (!same(e.value, text) && text.length <= MAX_KEYED) await keyByKey(e, text)
}

/** A field filled with `text` here, with no keyboard of the host's. */
export async function fill(e: Loose, text: string): Promise<Done> {
  const way = wayOf(e, text)
  if (way === 'choose') return choose(e, text)
  if (way === 'tick') {
    if (ticked(e) !== ON.test(text)) viewOf(e).HTMLElement.prototype.click.call(e)
    return OK
  }
  e.focus?.({ preventScroll: true })
  if (way === 'whole' && isField(e)) setWhole(e, text)
  else if (isField(e)) await fillText(e, text)
  else await fillRich(e, text)
  if (way !== 'whole' && !same(shown(e), text)) tellKept(e, text)
  return OK
}

// The field cleared, then each character as a key: keydown, keypress and beforeinput first, so
// a mask that takes the key itself (and cancels it) does; else the character goes in at the
// caret, and the input event follows.
async function keyByKey(e: Field, text: string): Promise<void> {
  const view = viewOf(e)
  setValue(e, '')
  changed(e, 'deleteContentBackward', null)
  for (const ch of text) {
    const init = {
      key: ch,
      code: physicalCode(ch),
      bubbles: true,
      cancelable: true,
      composed: true,
    }
    const before = { bubbles: true, cancelable: true, inputType: 'insertText', data: ch }
    const proceed =
      e.dispatchEvent(new view.KeyboardEvent('keydown', init)) &&
      e.dispatchEvent(new view.KeyboardEvent('keypress', init)) &&
      e.dispatchEvent(new view.InputEvent('beforeinput', before))
    if (proceed) {
      insert(e, ch)
      changed(e, 'insertText', ch)
    }
    e.dispatchEvent(new view.KeyboardEvent('keyup', init))
    await pause(KEY_PAUSE)
  }
  e.dispatchEvent(new view.Event('change', { bubbles: true }))
}

// One character at the caret, the caret after it.
function insert(e: Field, ch: string): void {
  let at: number | null | undefined = null
  try {
    at = e.selectionStart
  } catch {
    // A field of a type with no selection: the key goes in at its end.
  }
  at ??= e.value.length
  setValue(e, e.value.slice(0, at) + ch + e.value.slice(at))
  try {
    e.setSelectionRange(at + 1, at + 1)
  } catch {
    // A field of a type with no selection keeps its caret at its end.
  }
}
