/**
 * The composer's text field: an editor of plain words in which things stand (`chips.ts`,
 * `way.ts`), with the system's own keys, spelling and undo, a leading `/command` painted, and
 * nothing of a code editor. It is made once for a chat and speaks the draft's own terms: what the
 * person does is told as a message and a caret, and a message from elsewhere is shown (`show`) as
 * the one stretch that differs, so the caret, the undo and a word being composed stay.
 */
import { history, historyKeymap, insertNewline, standardKeymap } from '@codemirror/commands'
import type { Extension } from '@codemirror/state'
import { Annotation, Compartment, EditorState, Facet, Prec } from '@codemirror/state'
import type { ViewUpdate } from '@codemirror/view'
import { Decoration, EditorView, keymap } from '@codemirror/view'
import type { CommandView, DraftPart } from '@localix-code/contracts'

import type { Draft } from '../../host.tsx'
import { slashToken } from '../../lib/composer-text.ts'
import { MARK } from '../draft-text.ts'
import { usableDrag } from '../drop-data.ts'
import { chipsAtFirst, chipsIn, chipsOf, hostOf, messageOf, placing } from './chips.ts'
import { copiedAs, COPYING, keptIn } from './clip.ts'
import type { VoiceInField } from './spoken.ts'
import { SPEAKING, spokenIn, voiceOf } from './spoken.ts'
import { awaitedIn, awaiting, came, WAY } from './way.ts'

/** What the field tells, read as it happens: the handlers of the last drawing. */
export interface FieldEars {
  /** The person changed the message, or a file's place in it moved. */
  readonly typed: (message: Draft, caret: number) => void
  /** The caret moved, or the message was changed from elsewhere. */
  readonly moved: (text: string, caret: number) => void
  /** What stands in the field is another set now. */
  readonly standing: () => void
  /** A key before the field reads it; true when it was taken. */
  readonly key: (event: KeyboardEvent) => boolean
  readonly focus: (on: boolean) => void
  /** What a paste brings beside words; true when it was taken. */
  readonly paste: (event: ClipboardEvent) => boolean
}

/** How the field presents itself: its words when empty, its attributes, the agent's commands. */
export interface FieldFace {
  readonly placeholder: string
  readonly attributes: Readonly<Record<string, string>>
  readonly commands: readonly CommandView[]
}

export interface MessageField {
  /** What takes the keys. */
  readonly node: HTMLElement
  readonly view: EditorView
  /** Gives it the keys, the caret where the message has it: the node's own focus puts it first. */
  readonly focus: () => void
  /** Shows `message`, the caret at `caret` or, with none said, where the change leaves it; the
   *  change puts the file `arrived` in the place it was awaited in. */
  readonly show: (message: Draft, caret?: number, arrived?: string) => void
  readonly caret: () => { readonly from: number; readonly to: number }
  /** What is chosen in it is chosen no more: the caret stands where that ended. */
  readonly letGo: () => void
  /** Where the file `id` is awaited; null when it is not. */
  readonly awaitedAt: (id: string) => number | null
  readonly expect: (ids: readonly string[]) => void
  /** A voice waits or is heard at the caret; null, no more. */
  readonly speak: (how: VoiceInField | null) => void
  /** Where its words stand; null while none is heard. */
  readonly spokenAt: () => number | null
  readonly present: (face: FieldFace) => void
  readonly close: () => void
}

/** The change came from elsewhere: it is not told back as the person's. */
const shown = Annotation.define<true>()

const COMMANDS = Facet.define<readonly CommandView[], readonly CommandView[]>({
  combine: (all) => all[0] ?? [],
})

/** A leading `/command` the agent has, on the editor's own command colours. */
const PAINTED = EditorView.decorations.compute(['doc', COMMANDS], (state) => {
  const token = slashToken(state.doc.toString(), state.facet(COMMANDS))
  if (token === null) return Decoration.none
  return Decoration.set(Decoration.mark({ class: 'lx-slash-token' }).range(token.start, token.end))
})

/** A message sign by sign, a mark by what stands there. */
function signs(message: Draft): readonly unknown[] {
  let at = 0
  return message.text.split('').map((sign) => (sign === MARK ? message.parts[at++] : sign))
}

/** What of two messages is the same from the start, and from the end. */
function stretchOf(now: Draft, next: Draft) {
  const [a, b] = [signs(now), signs(next)]
  const least = Math.min(a.length, b.length)
  let start = 0
  while (start < least && a[start] === b[start]) start += 1
  let end = 0
  while (end < least - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1
  return { from: start, to: a.length - end, end: b.length - end }
}

/** The parts at the marks of `message` between `from` and `to`. */
function partsIn(message: Draft, from: number, to: number): readonly DraftPart[] {
  const before = message.text.slice(0, from).split(MARK).length - 1
  const inside = message.text.slice(from, to).split(MARK).length - 1
  return message.parts.slice(before, before + inside)
}

/** Marks what stands inside the selection, which the system paints over the words alone. */
function pick(view: EditorView): void {
  const { from, to } = view.state.selection.main
  const picked = new Set(chipsIn(view.state, from, to).map(({ chip }) => chip))
  for (const chip of chipsOf(view.state))
    hostOf(chip).toggleAttribute('data-picked', from !== to && picked.has(chip))
}

const standsOther = (update: ViewUpdate): boolean => {
  const [was, is] = [chipsOf(update.startState), chipsOf(update.state)]
  const [went, goes] = [awaitedIn(update.startState), awaitedIn(update.state)]
  const [spoke, speaks] = [spokenIn(update.startState), spokenIn(update.state)]
  return (
    spoke?.key !== speaks?.key ||
    // What came before a voice's words from another window: they start with a space now.
    spoke?.at !== speaks?.at ||
    was.length !== is.length ||
    went.length !== goes.length ||
    is.some((chip, at) => chip !== was[at]) ||
    goes.some((file, at) => file.key !== went[at]?.key)
  )
}

function told(update: ViewUpdate, ears: () => FieldEars): void {
  const { state } = update
  const { main } = state.selection
  if (standsOther(update)) ears().standing()
  if (update.selectionSet || update.docChanged) pick(update.view)
  const outside = update.transactions.some((each) => each.annotation(shown) === true)
  if (update.docChanged && !outside) ears().typed(messageOf(state), main.head)
  else if (update.docChanged || (update.selectionSet && main.empty))
    ears().moved(state.doc.toString(), main.head)
}

/** Words copied from a message here come back with what stood in them, and words put over things
 *  they still name leave those things there. */
function pasted(event: ClipboardEvent, view: EditorView): boolean {
  const said = event.clipboardData?.getData('text/plain') ?? ''
  const { from, to } = view.state.selection.main
  const under = chipsIn(view.state, from, to).map(({ chip }) => chip)
  const stretch = copiedAs(said) ?? keptIn(said, under)
  if (stretch === null) return false
  view.dispatch({
    changes: { from, to, insert: stretch.text },
    effects: placing(stretch.text, from, stretch.parts),
    selection: { anchor: from + stretch.text.length },
    userEvent: 'input.paste',
    scrollIntoView: true,
  })
  return true
}

/** Something the screen takes (`drop-zone.tsx`) let go over the words: it goes where it was let
 *  go, and the screen, which hears of it next, attaches it there. */
function dropped(event: DragEvent, view: EditorView): boolean {
  if (!usableDrag([...(event.dataTransfer?.types ?? [])])) return false
  const at = view.posAtCoords({ x: event.clientX, y: event.clientY })
  if (at !== null) view.dispatch({ selection: { anchor: at } })
  return true
}

/** One way of breaking lines, the field's own, so a place in the message is a place in the field. */
const asLines = (message: Draft): Draft =>
  message.text.includes('\r')
    ? { ...message, text: message.text.replaceAll(/\r\n?/g, '\n') }
    : message

/** What takes the keys, and how it is given them. */
const seatOf = (view: EditorView) => ({
  node: view.contentDOM,
  view,
  focus: () => view.focus(),
})

/** What an empty field asks for, drawn by its line's style (`composer.css`) and told by its name for
 *  it: never as letters in the field, which whoever reads it would take for what was typed. */
const asking = (words: string): Extension => [
  EditorView.contentAttributes.of({ 'aria-placeholder': words }),
  EditorView.decorations.compute(['doc'], (state) =>
    state.doc.length > 0
      ? Decoration.none
      : Decoration.set(Decoration.line({ attributes: { 'data-asks': words } }).range(0)),
  ),
]

const faceOf = (face: FieldFace): Extension => [
  asking(face.placeholder),
  EditorView.contentAttributes.of({ ...face.attributes }),
  COMMANDS.of(face.commands),
]

export function openField(args: {
  readonly parent: HTMLElement
  readonly first: Draft
  readonly face: FieldFace
  readonly ears: () => FieldEars
}): MessageField {
  const { parent, ears } = args
  const face = new Compartment()
  let worn = args.face
  const stateOf = (message: Draft): EditorState =>
    EditorState.create({
      doc: message.text,
      selection: { anchor: message.text.length },
      extensions: [
        chipsAtFirst(message.text, message.parts),
        WAY,
        SPEAKING,
        PAINTED,
        COPYING,
        history(),
        EditorView.lineWrapping,
        face.of(faceOf(worn)),
        Prec.highest(
          EditorView.domEventHandlers({
            keydown: (event) => ears().key(event),
            drop: dropped,
            paste: (event, view) => ears().paste(event) || pasted(event, view),
            focus: () => (ears().focus(true), false),
            blur: () => (ears().focus(false), false),
          }),
        ),
        keymap.of([
          // A line broken is a line broken: the next one starts at its start.
          { key: 'Enter', run: insertNewline, shift: insertNewline },
          ...historyKeymap,
          ...standardKeymap,
        ]),
        EditorView.updateListener.of((update) => told(update, ears)),
      ],
    })
  const view = new EditorView({ parent, state: stateOf(asLines(args.first)) })
  return {
    ...seatOf(view),
    caret: () => view.state.selection.main,
    letGo: () => view.dispatch({ selection: { anchor: view.state.selection.main.to } }),
    awaitedAt: (id) => awaitedIn(view.state).find((file) => file.id === id)?.at ?? null,
    expect: (ids) => {
      const now = awaitedIn(view.state)
      if (now.length === ids.length && now.every((file) => ids.includes(file.id))) return
      view.dispatch({ effects: awaiting.of(ids) })
    },
    ...voiceOf(view),
    present: (next) => {
      worn = next
      view.dispatch({ effects: face.reconfigure(faceOf(next)) })
    },
    show: (outer, caret, arrived) => {
      const message = asLines(outer)
      const now = messageOf(view.state)
      const { from, to, end } = stretchOf(now, message)
      if (from === to && from === end) {
        if (caret !== undefined) view.dispatch({ selection: { anchor: caret } })
        return
      }
      const insert = message.text.slice(from, end)
      const changes = view.state.changes({ from, to, insert })
      view.dispatch({
        changes,
        effects: [
          ...placing(insert, from, partsIn(message, from, end)),
          ...(arrived === undefined ? [] : [came.of(arrived)]),
        ],
        // What is put where the caret stands goes before it: the next word comes after.
        selection: { anchor: caret ?? changes.mapPos(view.state.selection.main.head, 1) },
        annotations: shown.of(true),
        scrollIntoView: caret !== undefined,
      })
      // A message gone is gone: the next one's undo does not bring its words back.
      if (message.text === '') view.setState(stateOf(message))
    },
    close: () => view.destroy(),
  }
}
