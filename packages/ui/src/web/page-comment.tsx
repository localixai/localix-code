/**
 * A comment on an element of a web page, for the agent (TERM-136): the person picks the element in
 * the page (`WebPages.pick`), types a note in this row under the page's bar, and Comment puts both
 * in the chat's composer: the page as a chip, then the element and the note as words. The person
 * sees what the agent will be told and sends it with the rest of their message; nothing goes
 * behind their back. What the element is comes from a stranger's page, so it is cut to its bound
 * and quoted as the page's words.
 */
import type { DraftPart } from '@localix-code/contracts'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../controls/button.tsx'

/** The bounds of what a comment carries: the element as the page names it, and the note. */
export const ELEMENT_MOST = 300
export const NOTE_MOST = 2000

/** An element the person picked, and the page it is on. */
export interface Picked {
  readonly element: string
  readonly url: string
  readonly title: string
}

/** What one line of the page's words may hold: no line breaks or backticks to close the quote. */
const quoted = (text: string): string =>
  text
    .replaceAll(/[\r\n`]+/g, ' ')
    .trim()
    .slice(0, ELEMENT_MOST)

/** The parts a comment puts in the composer: the page's chip, then the element and the note. */
export function commentParts(picked: Picked, note: string): readonly DraftPart[] {
  const label = picked.title.trim() === '' ? picked.url : picked.title.trim()
  const said = note.trim().slice(0, NOTE_MOST)
  return [
    { kind: 'ref', ref: { kind: 'page', tab: null, url: picked.url, label } },
    { kind: 'text', text: ` On the element \`${quoted(picked.element)}\`: ${said}` },
  ]
}

/** The row: what was picked, the note's field, Comment; Escape gives up. */
export function CommentRow(props: {
  readonly picked: Picked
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
      <span className="lx-web-comment-on" title={props.picked.element}>
        {quoted(props.picked.element)}
      </span>
      <input
        ref={field}
        className="lx-input lx-web-comment-field"
        placeholder="What should change here?"
        aria-label="Comment"
        value={note}
        maxLength={NOTE_MOST}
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
