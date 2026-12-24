/**
 * Commenting on a page (TERM-173). The mode's bar is over the page's foot, or in the place of the
 * page's own bar on a phone, so the page never moves under what is about to press it: it says what
 * to do, then how many comments the message has, and sends them or leads to the message. A note is
 * one line, as the chat's own field is, on what stands outlined in the page meanwhile: at the
 * element itself where the platform can (`note-over.tsx`), else in the bar's place, where a phone's
 * thumb and keyboard are.
 */
import { useEffect, useRef } from 'react'

import { ELEMENT_LIMITS } from '@localix-code/contracts'

import { SendButton } from '../composer/send-button.tsx'
import { Button, IconButton } from '../controls/button.tsx'
import type { Sent } from '../lib/message-ways.ts'
import { commentsWords } from './comments-words.ts'
import type { PageCommenting, Writing } from './use-comments.ts'

/** What the bar says: what to do, how many comments the message has, or how they went. */
function sayOf(press: string, count: number, sent: Sent | null, over: boolean): string {
  if (sent !== null) return sent === 'now' ? 'Sent' : 'Queued until the turn ends'
  if (count === 0) return `${press} what to change`
  // A phone's bar has no room for more.
  return over ? `${commentsWords(count)} in your message` : commentsWords(count)
}

/** The mode's bar: what to do, then where the comments go, and out. Over the page where it can be. */
export function CommentBar(props: {
  /** What a press is here: a finger's tap, a pointer's click. */
  readonly press: 'Tap' | 'Click'
  readonly over: boolean
  readonly comments: PageCommenting
}) {
  const { press, over, comments } = props
  const { count, way, toggle } = comments
  const goes = count > 0 && way.sent === null
  return (
    <div
      className={over ? 'lx-web-ask lx-web-pill' : 'lx-web-foot lx-web-ask'}
      data-lx-over={over ? '' : undefined}
      role="group"
      aria-label="Comments"
    >
      <p aria-live="polite">{sayOf(press, count, way.sent, over)}</p>
      {goes ? (
        <>
          <Button look="quiet" onClick={way.toMessage}>
            To Message
          </Button>
          <Button look="ink" onClick={way.send}>
            Send
          </Button>
        </>
      ) : null}
      {way.sent === null ? (
        <IconButton icon="cross" label="Stop Commenting" onClick={toggle} />
      ) : null}
    </div>
  )
}

/** The note's one button: out of it while nothing new is written, then the way to keep it. */
function NoteEnd({
  writing,
  comments,
}: {
  readonly writing: Writing
  readonly comments: PageCommenting
}) {
  const old = writing.comment !== null
  if (writing.text.trim() === '' || writing.text === writing.comment?.note)
    return <IconButton icon="cross" label="Cancel" onClick={comments.drop} />
  return (
    <SendButton
      stop={false}
      queues={false}
      ready
      sent={0}
      says={old ? 'Save Comment' : 'Add Comment'}
      press={comments.keep}
    />
  )
}

/** The note on one element, a line as the chat's field is: what it is on is outlined in the page, so
 *  no words say it. One made before can be deleted. */
export function PageNote(props: {
  readonly writing: Writing
  readonly comments: PageCommenting
  /** The keys come to the app: the page had them as it was pressed. */
  readonly keys: () => void
}) {
  const { writing, comments, keys } = props
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const at = field.current
    at?.focus()
    at?.setSelectionRange(at.value.length, at.value.length)
    keys()
  }, [writing.picked])
  return (
    <div className="lx-web-note" role="group" aria-label="Comment">
      <div className="lx-composer">
        <div className="lx-web-note-field">
          <div className="lx-composer-field">
            <div className="lx-composer-sizer" aria-hidden="true">{`${writing.text} `}</div>
            <textarea
              ref={field}
              className="lx-composer-input"
              rows={1}
              placeholder="What should change here?"
              aria-label="Comment"
              enterKeyHint="done"
              value={writing.text}
              maxLength={ELEMENT_LIMITS.note}
              spellCheck
              onChange={(event) => comments.type(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape') {
                  event.preventDefault()
                  comments.drop()
                } else if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  comments.keep()
                }
              }}
            />
          </div>
          {writing.comment === null ? null : (
            <IconButton icon="trash" label="Delete Comment" onClick={comments.remove} />
          )}
          <NoteEnd writing={writing} comments={comments} />
        </div>
      </div>
    </div>
  )
}
