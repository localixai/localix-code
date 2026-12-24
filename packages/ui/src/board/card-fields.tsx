/**
 * The card's fields a person writes in: its title and note, kept on leaving the field, and a writer
 * for words to the agent (a comment, what is still wrong) sent by its button or ⌘↩. What the person
 * wrote is never lost to a change that met another: a field keeps its words until localixd took its
 * own change, and keeps them when that change was refused (`status.refused`), the task shown as it
 * is now.
 */
import type { TasksStatus } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'

/**
 * Follows the change a field sent: `kept` once localixd answered it, `refused` once it did not;
 * the field decides what to do with its words then.
 */
function useSent(
  status: TasksStatus,
  ended: (how: 'kept' | 'refused') => void,
): { readonly waiting: boolean; readonly send: (operation: string) => void } {
  const [sent, setSent] = useState<string | null>(null)
  const end = useRef(ended)
  end.current = ended
  useEffect(() => {
    if (sent === null) return
    const how = status.answered.includes(sent) ? 'kept' : status.refused === sent ? 'refused' : null
    if (how === null) return
    setSent(null)
    end.current(how)
  }, [status, sent])
  return { waiting: sent !== null, send: setSent }
}

const modifiedEnter = (event: KeyboardEvent): boolean =>
  event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing

/**
 * The title or the note, as text that is its own field: kept as it leaves the field when it
 * changed (a title also by Return); an empty title goes back to the one held.
 */
export function CardText(props: {
  readonly value: string
  readonly status: TasksStatus
  readonly keep: (text: string) => string | null
  readonly title?: boolean
  readonly label: string
  readonly placeholder?: string
}) {
  const { value, title = false } = props
  const [draft, setDraft] = useState(value)
  const [held, setHeld] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const sent = useSent(props.status, (how) => setHeld(how === 'refused'))
  // The text as localixd has it, unless the person is writing or their own change is out.
  useLayoutEffect(() => {
    if (document.activeElement !== field.current && !sent.waiting && !held) setDraft(value)
  }, [value, sent.waiting, held])
  useLayoutEffect(() => {
    const node = field.current
    if (!title || node === null) return
    node.style.removeProperty('height')
    node.style.height = `${node.scrollHeight}px`
  }, [title, draft])
  const leave = () => {
    const text = title ? draft.trim() : draft
    if (title && text === '') return setDraft(value)
    if (text === value) return setHeld(false)
    const operation = props.keep(text)
    if (operation !== null) sent.send(operation)
    setHeld(false)
  }
  return (
    <textarea
      ref={field}
      className={`lx-input ${title ? 'lx-card-title' : 'lx-card-note'}`}
      rows={title ? 1 : 4}
      value={draft}
      aria-label={props.label}
      placeholder={props.placeholder}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (title && event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      onBlur={leave}
    />
  )
}

/** Words for the agent (a comment, what is still wrong), sent by the button or ⌘↩. */
export function Writer(props: {
  readonly label: string
  readonly button: string
  readonly status: TasksStatus
  readonly send: (text: string) => string
  readonly done?: () => void
  readonly focus?: boolean
}) {
  const [draft, setDraft] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  const { done } = props
  const sent = useSent(props.status, (how) => {
    if (how === 'refused') return
    setDraft('')
    done?.()
  })
  useLayoutEffect(() => {
    if (props.focus === true) field.current?.focus()
  }, [props.focus])
  const send = () => {
    if (draft.trim() === '' || sent.waiting) return
    sent.send(props.send(draft.trim()))
  }
  return (
    <div className="lx-card-writer">
      <textarea
        ref={field}
        className="lx-input"
        rows={3}
        aria-label={props.label}
        placeholder={props.label}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (!modifiedEnter(event)) return
          event.preventDefault()
          send()
        }}
      />
      <div className="lx-card-row">
        <span className="lx-card-hint">⌘↩ sends</span>
        <Button small disabled={draft.trim() === '' || sent.waiting} onClick={send}>
          {props.button}
        </Button>
      </div>
    </div>
  )
}
