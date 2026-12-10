/**
 * The ui's one dialog: a card over a veil that asks before something that cannot be undone
 * (removing, deleting, signing out) or takes one line of text (a new name). It never moves what
 * is under it: the screen stays as it was, out of reach until the dialog closes. Its words are a
 * question and one sentence of what happens; its buttons Cancel and the act, the act the one
 * accent (red when it cannot be undone). Escape is Cancel, Return in its field the act; a host
 * with a layer stack (the phone's Back) is told it opened (`Slots.useLayer`).
 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, RefObject } from 'react'
import { createPortal } from 'react-dom'

import { Icon } from '../icons/icon.tsx'
import { CodeCells } from './code-cells.tsx'
import type { IconName } from '../lib/icon-names.ts'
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
  /** Waiting for the act's answer: its button is off. */
  readonly busy?: boolean
  readonly onYes: (text?: string) => void
  readonly onClose: () => void
}

function noLayer(): void {}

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
function useFirstFocus(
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

function Card(props: DialogProps) {
  const { tone, icon, title, detail, yes, no, field, busy, onYes, onClose } = props
  const [text, setText] = useState(field?.value ?? '')
  const input = useRef<HTMLInputElement>(null)
  const act = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useFirstFocus(form, tone === 'danger' ? cancel : act, input)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])
  const empty = field !== undefined && (field.code ? text.length < field.code : text.trim() === '')
  const submit = (event: FormEvent) => {
    // React carries an event from a portal up its own tree: the form the dialog was opened from
    // must not take this one as its own.
    event.preventDefault()
    event.stopPropagation()
    if (busy || empty) return
    onYes(field ? text.trim() : undefined)
  }
  return (
    <div className="lx-dialog" onPointerDown={(event) => event.stopPropagation()}>
      <form
        ref={form}
        className="lx-dialog-card"
        data-tone={tone}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="lx-dialog-title"
        aria-describedby="lx-dialog-detail"
        onSubmit={submit}
        noValidate
      >
        <span className="lx-dialog-mark" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <h2 id="lx-dialog-title" className="lx-dialog-title">
          {title}
        </h2>
        <p id="lx-dialog-detail" className="lx-dialog-detail">
          {detail}
        </p>
        {field ? <Field field={field} text={text} setText={setText} input={input} /> : null}
        <div className="lx-dialog-acts">
          <button
            ref={cancel}
            type="button"
            className="lx-button lx-button-quiet"
            onClick={onClose}
          >
            {no ?? 'Cancel'}
          </button>
          <button
            ref={act}
            type="submit"
            className="lx-button lx-dialog-yes"
            disabled={busy === true || empty}
          >
            {yes}
          </button>
        </div>
      </form>
    </div>
  )
}
