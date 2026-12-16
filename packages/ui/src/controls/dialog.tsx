/**
 * The ui's one dialog: a card over a veil that asks before something that cannot be undone
 * (removing, deleting, signing out) or takes one line of text (a new name). It never moves what
 * is under it: the screen stays as it was, out of reach until the dialog closes. Laid out as a
 * desktop dialog: a head (its glyph, the question, Close), a body between two hairlines (one
 * sentence of what happens, then what it asks), and its buttons at the right of its foot, Cancel
 * and the act, the act the one accent (red when it cannot be undone). Escape is Cancel, Return in its field the act; a host
 * with a layer stack (the phone's Back) is told it opened (`Slots.useLayer`). What the act needs
 * picked first (a folder to open) stands under the sentence as the dialog's `body`; one choice
 * beside the act (Do Not Ask Again) is its `option`, a row with a switch. A dialog that announces
 * or guides rather than asks (a computer to add, this browser to allow) tells it with a `picture`,
 * the product's own line pictures in motion (`ProductPicture` live): then it stands as a story,
 * the picture over its title and sentence, all centred, the buttons centred under them, and no
 * head row (Escape and its buttons close it).
 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'

import { Icon } from '../icons/icon.tsx'
import { CodeCells } from './code-cells.tsx'
import { SwitchMark } from './switch.tsx'
import type { IconName } from '../lib/icon-names.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { useSlots } from '../slots.tsx'

/**
 * A field the dialog asks to fill: its name for assistive tools and what it holds at first; with
 * `code`, a code of that many digits typed into cells (`CodeCells`), the act off until it is whole.
 */
interface DialogField {
  readonly label: string
  readonly value: string
  readonly maxLength?: number
  readonly code?: number
}

interface DialogOption {
  readonly label: string
  readonly on: boolean
  readonly set: (on: boolean) => void
}

export interface DialogProps {
  readonly open: boolean
  /** `danger` for what cannot be undone, the act in red; `neutral` otherwise. */
  readonly tone: 'danger' | 'neutral'
  readonly icon: IconName
  readonly title: string
  readonly detail: string
  /** The act's words (Remove, Delete, Save). */
  readonly yes: string
  /** Cancel's words, when not Cancel. */
  readonly no?: string
  readonly field?: DialogField
  /** What the act needs picked first, under the sentence (a folder walked to). */
  readonly body?: ReactNode
  /** One choice beside the act (Do Not Ask Again): a row the width of the card, its words on the
   * left and its switch on the right, as a settings row has it. */
  readonly option?: DialogOption
  /** Waiting for the act's answer: its button is off. */
  readonly busy?: boolean
  /** The act is off until the body has what it needs (a folder chosen in it). */
  readonly off?: boolean
  /** Nothing to decide, only to read and close (a line to copy): the act alone, no Cancel. */
  readonly solo?: boolean
  /** The picture a story dialog opens with (`ProductPicture`, live); none, the dialog asks. */
  readonly picture?: ReactNode
  readonly onYes: (text?: string) => void
  /** Cancel's own act where it is more than putting the dialog away (Deny): Escape, the close
   *  and a press outside stay `onClose`. None: Cancel closes. */
  readonly onNo?: () => void
  readonly onClose: () => void
}

/** A host with no layer stack: nothing to tell. */
export function noLayer(): void {}

export function Dialog(props: DialogProps) {
  const slots = useSlots()
  const useLayer = slots.useLayer ?? noLayer
  useLayer(props.open, props.onClose)
  if (!props.open || typeof document === 'undefined') return null
  const card = <Card {...props} />
  if (slots.frameDialog) return slots.frameDialog(card, props.onClose)
  return createPortal(card, document.body)
}

/**
 * The field takes the keys first; else the act, but a dangerous act never: there Cancel, so a
 * stray Return does not delete. While it is open the keys stay in it: what is under it is out of
 * reach, so a screen that takes the keys as it opens beneath the dialog gives them back. On close
 * the keys go back where they were.
 */
export function useFirstFocus(
  card: RefObject<HTMLElement | null>,
  first: RefObject<HTMLElement | null>,
  input: RefObject<HTMLInputElement | null>,
): void {
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const take = () => (input.current ?? first.current)?.focus({ preventScroll: true })
    take()
    input.current?.select()
    const keep = (event: FocusEvent) => {
      if (event.target instanceof Node && card.current?.contains(event.target)) return
      take()
    }
    document.addEventListener('focusin', keep)
    return () => {
      document.removeEventListener('focusin', keep)
      before?.focus({ preventScroll: true })
    }
  }, [card, first, input])
}

/** What the dialog asks to fill: a code in cells, or one line of text. */
function Field(props: {
  readonly field: DialogField
  readonly text: string
  readonly setText: (text: string) => void
  readonly input: RefObject<HTMLInputElement | null>
}) {
  const { field, text, setText, input } = props
  if (field.code)
    return (
      <CodeCells
        length={field.code}
        value={text}
        set={setText}
        label={field.label}
        inputRef={input}
      />
    )
  return (
    <input
      ref={input}
      className="lx-input lx-dialog-field"
      aria-label={field.label}
      value={text}
      maxLength={field.maxLength ?? 80}
      autoComplete="off"
      spellCheck={false}
      onChange={(event) => setText(event.target.value)}
    />
  )
}

/** The dialog's one option: the whole row is its switch. */
function OptionRow({ option }: { readonly option: DialogOption }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={option.on}
      className="lx-dialog-option"
      onClick={() => option.set(!option.on)}
    >
      <span>{option.label}</span>
      <SwitchMark on={option.on} />
    </button>
  )
}

/** The head: its glyph, the question, and Close at the right. */
function Head(props: {
  readonly icon: IconName
  readonly title: string
  readonly close: () => void
}) {
  return (
    <header className="lx-dialog-head">
      <span className="lx-dialog-mark" aria-hidden="true">
        <Icon name={props.icon} size={16} />
      </span>
      <h2 id="lx-dialog-title" className="lx-dialog-title">
        {props.title}
      </h2>
      <button
        type="button"
        className="lx-dialog-x"
        aria-label="Close"
        title="Close"
        onClick={props.close}
      >
        <Icon name="cross" size={14} />
      </button>
    </header>
  )
}

/** What a dialog that asks holds: the head, then the body between two hairlines. */
function Asked(props: { readonly dialog: DialogProps; readonly inner: ReactNode }) {
  const { icon, title, detail, onClose } = props.dialog
  return (
    <>
      <Head icon={icon} title={title} close={onClose} />
      <div className="lx-dialog-body">
        <p id="lx-dialog-detail" className="lx-dialog-detail">
          {detail}
        </p>
        {props.inner}
      </div>
    </>
  )
}

/** What a story dialog holds: its picture, its title and sentence, and what it asks, centred. */
function Story(props: { readonly dialog: DialogProps; readonly inner: ReactNode }) {
  const { picture, title, detail } = props.dialog
  return (
    <div className="lx-dialog-story">
      <div className="lx-dialog-picture">{picture}</div>
      <h2 id="lx-dialog-title" className="lx-dialog-title">
        {title}
      </h2>
      <p id="lx-dialog-detail" className="lx-dialog-detail">
        {detail}
      </p>
      {props.inner}
    </div>
  )
}

/** The buttons: Cancel (but for a `solo` dialog), then the act. */
function Acts(props: {
  readonly dialog: DialogProps
  readonly off: boolean
  readonly cancel: RefObject<HTMLButtonElement | null>
  readonly act: RefObject<HTMLButtonElement | null>
}) {
  const { solo, no, yes, onClose, onNo } = props.dialog
  return (
    <div className="lx-dialog-acts" data-solo={solo ? '' : undefined}>
      {solo ? null : (
        <button
          ref={props.cancel}
          type="button"
          className="lx-button lx-button-quiet"
          onClick={onNo ?? onClose}
        >
          {no ?? 'Cancel'}
        </button>
      )}
      <button
        ref={props.act}
        type="submit"
        className="lx-button lx-dialog-yes"
        disabled={props.off}
      >
        {yes}
      </button>
    </div>
  )
}

/** Escape closes the dialog, before anything under it hears the key. */
export function useEscape(close: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [close])
}

function Card(props: DialogProps) {
  const { tone, field, body, option, busy, onYes } = props
  const [text, setText] = useState(field?.value ?? '')
  const input = useRef<HTMLInputElement>(null)
  const act = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useFirstFocus(form, tone === 'danger' ? cancel : act, input)
  useEscape(props.onClose)
  const empty = field !== undefined && (field.code ? text.length < field.code : text.trim() === '')
  const submit = (event: FormEvent) => {
    // React carries an event from a portal up its own tree: the form the dialog was opened from
    // must not take this one as its own.
    event.preventDefault()
    event.stopPropagation()
    if (busy || props.off || empty) return
    onYes(field ? text.trim() : undefined)
  }
  const inner = (
    <>
      {field ? <Field field={field} text={text} setText={setText} input={input} /> : null}
      {body ?? null}
      {option ? <OptionRow option={option} /> : null}
    </>
  )
  const story = props.picture !== undefined
  // In a phone's window the dialog is a sheet from the screen's foot (`phone-dialog.css`).
  const phone = usePhoneWindow()
  return (
    <div
      className="lx-dialog lx-ground"
      data-phone={phone || undefined}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <form
        ref={form}
        className="lx-dialog-card"
        data-tone={tone}
        data-story={story ? '' : undefined}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="lx-dialog-title"
        aria-describedby="lx-dialog-detail"
        onSubmit={submit}
        noValidate
      >
        {story ? <Story dialog={props} inner={inner} /> : <Asked dialog={props} inner={inner} />}
        <Acts
          dialog={props}
          off={busy === true || props.off === true || empty}
          cancel={cancel}
          act={act}
        />
      </form>
    </div>
  )
}
