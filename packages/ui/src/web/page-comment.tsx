/**
 * A comment on an element of a web page, for the agent (TERM-136): the person picks the element in
 * the page (`WebPages.pick`), types a note in this row under the page's bar, and Comment puts one
 * chip in the chat's composer, an `element` ref like a file's: the note, the element's evidence as
 * it was picked and the page as seen (its target, address, title, load). The words of the message
 * stay the person's; the chip is seen, removed or sent with them, nothing behind their back. What
 * the element is comes from a stranger's page, so each field is cut to its bound
 * (`ELEMENT_LIMITS`).
 */
import type { DraftPart, ElementEvidence } from '@localix-code/contracts'
import { ELEMENT_LIMITS } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'
import type { PickedElement } from './web-pages.ts'

type RefPart = Extract<DraftPart, { kind: 'ref' }>

/** A line of the page's words as the row and the chip show it: one line, to its bound. */
const line = (text: string, most: number): string =>
  text.replaceAll(/\s+/g, ' ').trim().slice(0, most)

/** What names an element: its accessible name, else its role. */
const elementLabel = (element: ElementEvidence): string =>
  line(element.name, ELEMENT_LIMITS.name) || element.role

/** The chip a comment puts in the composer: `page` the page's id in the window, `id` the comment's
 *  own, so two notes on one element stay two chips. */
export function commentRef(
  picked: PickedElement,
  note: string,
  ids: { readonly page: string; readonly id: string },
): RefPart {
  const title = picked.title.trim()
  return {
    kind: 'ref',
    ref: {
      kind: 'element',
      id: ids.id,
      page: {
        target: { kind: 'internal', id: ids.page },
        url: picked.url,
        label: title === '' ? picked.url : title,
        epoch: picked.epoch,
      },
      note: note.trim().slice(0, ELEMENT_LIMITS.note),
      element: picked.element,
      label: elementLabel(picked.element),
    },
  }
}

/** The row: what was picked, the note's field, Comment; Escape gives up. */
export function CommentRow(props: {
  readonly picked: PickedElement
  readonly send: (note: string) => void
  readonly close: () => void
}) {
  const [note, setNote] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [props.picked])
  const send = () => {
    if (note.trim() === '') return
    props.send(note)
  }
  return (
    <div className="lx-web-comment" role="group" aria-label="Comment on an Element">
      <span
        className="lx-web-comment-on"
        title={props.picked.element.selector ?? props.picked.element.role}
      >
        {elementLabel(props.picked.element)}
      </span>
      <input
        ref={field}
        className="lx-input lx-web-comment-field"
        placeholder="What should change here?"
        aria-label="Comment"
        value={note}
        maxLength={ELEMENT_LIMITS.note}
        spellCheck
        onChange={(event) => setNote(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Escape') {
            event.preventDefault()
            props.close()
          } else if (event.key === 'Enter') {
            event.preventDefault()
            send()
          }
        }}
      />
      <Button look="ink" disabled={note.trim() === ''} onClick={send}>
        Comment
      </Button>
      <Button look="quiet" onClick={props.close}>
        Cancel
      </Button>
    </div>
  )
}
