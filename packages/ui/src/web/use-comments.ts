/**
 * Commenting on a page as a mode (TERM-173): turned on once, it stays until Done, every press in the
 * page the start of a comment or, on an element that has one, its editing. What was typed is kept
 * when another element is pressed instead. The comments themselves are the message's
 * (`page-comments.ts`); this holds only what is being made now, and keeps the page's numbers in step.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import type { UiHost } from '../host.tsx'
import { EMPTY_DRAFT, useHost } from '../host.tsx'
import { feelTouch } from '../lib/feel.ts'
import { uuid } from '../lib/prompt-key.ts'
import { commentRef } from './page-comments.ts'
import type { Comment } from './page-comments.ts'
import { commentAt, commentsOn, marksOf, withComment, withoutComment } from './page-comments.ts'
import type { CommentsWay } from './comments-way.ts'
import { useCommentsWay } from './comments-way.ts'
import type { PageState, PickedElement, WebPages } from './web-pages.ts'

/** A comment being written: what on, the one it changes (null: a new one), and its words so far. */
export interface Writing {
  readonly picked: PickedElement
  readonly comment: Comment | null
  readonly text: string
}

export interface PageCommenting {
  /** The mode is on: a press in the page is for a comment. */
  readonly on: boolean
  readonly count: number
  readonly writing: Writing | null
  /** Where they go from here. */
  readonly way: CommentsWay
  readonly toggle: () => void
  readonly type: (text: string) => void
  /** Keeps what is written; with nothing written, the comment goes. */
  readonly keep: () => void
  readonly remove: () => void
  /** Lets go of what is written, as it was before. */
  readonly drop: () => void
  /** One step back: out of what is written, else out of the mode. */
  readonly back: () => void
}

/** The draft of the chat in front, as it changes. */
function useDraftHere(host: UiHost) {
  const subscribe = useCallback(
    (heard: () => void) => host.followDrafts?.(heard) ?? (() => undefined),
    [host],
  )
  const read = () => (host.draftKey ? host.readDraft(host.draftKey()) : EMPTY_DRAFT)
  return useSyncExternalStore(subscribe, read, read)
}

/** The draft with what is `writing` in it, or without it where nothing was written. */
function written(host: UiHost, page: string, { picked, comment, text }: Writing): void {
  if (!host.draftKey) return
  const key = host.draftKey()
  const draft = host.readDraft(key)
  if (text.trim() === '') {
    if (comment !== null) host.writeDraft(key, withoutComment(draft, page, comment.id))
    return
  }
  const id = comment?.id ?? `comment-${uuid()}`
  const { ref } = commentRef(picked, text, { page, id })
  host.writeDraft(key, withComment(draft, ref))
}

export function usePageComments(pages: WebPages, page: string, state: PageState): PageCommenting {
  const host = useHost()
  const draft = useDraftHere(host)
  const comments = useMemo(() => commentsOn(draft, page), [draft, page])
  const [on, setOn] = useState(false)
  const [writing, setWriting] = useState<Writing | null>(null)
  const now = useRef({ comments, writing, state })
  now.current = { comments, writing, state }

  const keep = useCallback(() => {
    const at = now.current.writing
    if (at === null) return
    written(host, page, at)
    if (at.text.trim() !== '') feelTouch('choice')
    setWriting(null)
  }, [host, page])

  const leave = () => {
    keep()
    setOn(false)
  }
  const way = useCommentsWay(leave)

  // One pick after another while the mode is on. A pick that ends with nothing as the page goes on
  // is made again in the document that comes (`epoch`); else the person gave up in the page.
  const [turn, next] = useState(0)
  useEffect(() => {
    if (!on) return undefined
    let live = true
    const { epoch } = now.current.state
    const ended = (picked: PickedElement | null) => {
      if (!live) return
      if (picked === null) {
        const { loading, epoch: later } = now.current.state
        if (!loading && later === epoch) setOn(false)
        return
      }
      keep()
      way.goOn()
      const comment = commentAt(now.current.comments, picked)
      setWriting({ picked, comment, text: comment?.note ?? '' })
      next((count) => count + 1)
    }
    pages.pick(page).then(ended, () => ended(null))
    return () => {
      live = false
    }
  }, [on, turn, pages, page, keep, state.epoch])
  useEffect(() => {
    if (!on) return undefined
    return () => pages.unpick(page)
  }, [on, pages, page])

  const marks = marksOf(comments, state.url, writing?.picked ?? null)
  const shown = JSON.stringify(marks)
  const told = useRef('')
  useEffect(() => {
    // A page with nothing to show was never told anything: it is left alone.
    if (told.current === '' && marks.marks.length === 0 && marks.on === null) return
    told.current = shown
    pages.marks(page, marks)
  }, [pages, page, shown, state.epoch])

  const drop = () => setWriting(null)
  return {
    on,
    count: comments.length,
    writing,
    way,
    toggle: () => (on ? leave() : setOn(true)),
    type: (text) => setWriting((at) => (at === null ? null : { ...at, text })),
    keep,
    remove: () => {
      if (writing !== null) written(host, page, { ...writing, text: '' })
      setWriting(null)
    },
    drop,
    back: () => (writing === null ? setOn(false) : drop()),
  }
}
