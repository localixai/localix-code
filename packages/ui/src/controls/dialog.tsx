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
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent, ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'

import { Icon } from '../icons/icon.tsx'
import { feelTouch } from '../lib/feel.ts'
import type { IconName } from '../lib/icon-names.ts'
import { usePhoneWindow } from '../lib/screen.ts'
import { MOTION } from '../motion/transitions.ts'
import { useSlots } from '../slots.tsx'
import { CodeCells } from './code-cells.tsx'
import { noLayer, useEscape, useFirstFocus } from './dialog-hooks.ts'
import { SwitchMark } from './switch.tsx'

export { useEscape }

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

export function Dialog(props: DialogProps) {
  const slots = useSlots()
  const useLayer = slots.useLayer ?? noLayer
  useLayer(props.open, props.onClose)
  if (typeof document === 'undefined') return null
  if (slots.frameDialog) {
    if (!props.open) return null
    return slots.frameDialog(<Card {...props} />, props.onClose)
  }
  return createPortal(
    <AnimatePresence>{props.open ? <Card key="dialog" {...props} /> : null}</AnimatePresence>,
    document.body,
  )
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
      onClick={() => {
        feelTouch('toggle')
        option.set(!option.on)
      }}
    >
      <span>{option.label}</span>
      <SwitchMark on={option.on} />
    </button>
  )
}

/** The head: its glyph, the question, and Close at the right. */
function Head(props: {
  readonly titleId: string
  readonly icon: IconName
  readonly title: string
  readonly close: () => void
}) {
  return (
    <header className="lx-dialog-head">
      <span className="lx-dialog-mark" aria-hidden="true">
        <Icon name={props.icon} size={16} />
      </span>
      <h2 id={props.titleId} className="lx-dialog-title">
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
function Asked(props: {
  readonly titleId: string
  readonly detailId: string
  readonly dialog: DialogProps
  readonly inner: ReactNode
}) {
  const { icon, title, detail, onClose } = props.dialog
  return (
    <>
      <Head titleId={props.titleId} icon={icon} title={title} close={onClose} />
      <div className="lx-dialog-body">
        <p id={props.detailId} className="lx-dialog-detail">
          {detail}
        </p>
        {props.inner}
      </div>
    </>
  )
}

/** What a story dialog holds: its picture, its title and sentence, and what it asks, centred. */
function Story(props: {
  readonly titleId: string
  readonly detailId: string
  readonly dialog: DialogProps
  readonly inner: ReactNode
}) {
  const { picture, title, detail } = props.dialog
  return (
    <div className="lx-dialog-story">
      <div className="lx-dialog-picture">{picture}</div>
      <h2 id={props.titleId} className="lx-dialog-title">
        {title}
      </h2>
      <p id={props.detailId} className="lx-dialog-detail">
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

function cardMotion(still: boolean, phone: boolean) {
  return {
    initial: still ? { opacity: 0 } : { opacity: 0, y: phone ? 16 : -4, scale: phone ? 1 : 0.98 },
    animate: { opacity: 1, y: 0, scale: 1, transition: still ? MOTION.fade : MOTION.in },
    exit: { opacity: 0, transition: MOTION.out },
  }
}

function Card(props: DialogProps) {
  const { tone, field, body, option, busy, onYes } = props
  const [text, setText] = useState(field?.value ?? '')
  const input = useRef<HTMLInputElement>(null)
  const act = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const id = useId()
  const titleId = `${id}-title`
  const detailId = `${id}-detail`
  const phone = usePhoneWindow()
  const motionProps = cardMotion(useReducedMotion() ?? false, phone)
  useFirstFocus(form, tone === 'danger' ? cancel : act, input)
  useEscape(props.onClose)
  useEffect(() => {
    if (tone === 'danger') feelTouch('warning')
  }, [tone])
  const empty = field !== undefined && (field.code ? text.length < field.code : text.trim() === '')
  const off = busy === true || props.off === true || empty
  const submit = (event: FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    if (off) return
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
  return (
    <motion.div
      className="lx-dialog lx-ground"
      data-phone={phone || undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: MOTION.in }}
      exit={{ opacity: 0, transition: MOTION.out }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <motion.form
        ref={form}
        className="lx-dialog-card"
        data-tone={tone}
        data-story={story ? '' : undefined}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={detailId}
        {...motionProps}
        onSubmit={submit}
        noValidate
      >
        {story ? (
          <Story titleId={titleId} detailId={detailId} dialog={props} inner={inner} />
        ) : (
          <Asked titleId={titleId} detailId={detailId} dialog={props} inner={inner} />
        )}
        <Acts dialog={props} off={off} cancel={cancel} act={act} />
      </motion.form>
    </motion.div>
  )
}
