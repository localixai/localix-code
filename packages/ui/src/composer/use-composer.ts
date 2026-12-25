/**
 * The composer's behaviour without its look: the draft (text and chips), the implicit editor
 * chip, the popup, sending (a new idempotency key per prompt, `DraftPart[]` text first), stopping,
 * accepting a row (a mention becomes a chip and its typed `@query` goes; a command is written at
 * the start), the keys, and attaching. `composer.tsx` draws it.
 */
import type { DraftPart, SessionView } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'

import type { Draft } from '../host.tsx'
import { useHost } from '../host.tsx'
import { withCommand, withMention } from '../lib/composer-text.ts'
import { feelTouch } from '../lib/feel.ts'
import { BUSY } from '../lib/session-facts.ts'
import { addParts, draftParts, dropLast, insertParts } from './draft-parts.ts'
import { keyHandler } from './composer-keys.ts'
import { useAttaching } from './use-attaching.ts'
import { useDraft } from './use-draft.ts'
import { useImplicit } from './use-implicit.ts'
import { useRowPicks } from './use-row-picks.ts'
import { useSuggest } from './use-suggest.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { offerCaret } from '../lib/caret.ts'
import type { Sent } from '../lib/message-ways.ts'
import { useMessageWays } from '../lib/message-ways.ts'

/** Puts the caret where an edit left it, once the field shows the edit; a field opened on a kept
 *  draft has it after the last word, where the next one goes. */
export function useCaret(input: RefObject<HTMLTextAreaElement | null>, draft: Draft) {
  const caret = useRef<number | null>(draft.text.length)
  useLayoutEffect(() => {
    if (caret.current === null || !input.current) return
    input.current.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [input, draft])
  return caret
}

export interface ComposerOptions {
  readonly enterSends: boolean
  readonly implicitContext: boolean
  /** Cmd/Ctrl+. in the field: opens the model picker. */
  readonly openModel: () => void
}

/** Chips added and taken off, and a prompt's parts put back, words and all. */
function draftEdits(
  update: (change: (draft: Draft) => Draft) => void,
  input: RefObject<HTMLTextAreaElement | null>,
) {
  return {
    attach: (more: readonly DraftPart[]) =>
      update((now) => ({ ...now, parts: addParts(now.parts, more) })),
    restore: (more: readonly DraftPart[]) => {
      update((now) => insertParts(now, more))
      offerCaret(input.current)
    },
    detach: (index: number) =>
      update((now) => ({ ...now, parts: now.parts.filter((_, at) => at !== index) })),
  }
}

/** Ref-backed stable callbacks so toolbar and chip children do not re-render on each keystroke. */
function useStableActs(acts: {
  readonly press: () => void
  readonly mention: () => void
  readonly command: () => void
  readonly detach: (index: number) => void
}) {
  const latest = useRef(acts)
  latest.current = acts
  return {
    press: useCallback(() => latest.current.press(), []),
    mention: useCallback(() => latest.current.mention(), []),
    command: useCallback(() => latest.current.command(), []),
    detach: useCallback((index: number) => latest.current.detach(index), []),
  }
}

/** The field's own signs, written from the buttons: an `@` at the caret, a `/` at the start. */
const signsOf = (
  input: RefObject<HTMLTextAreaElement | null>,
  draft: Draft,
  edit: (next: Draft & { caret: number }) => void,
) => ({
  mention: () => {
    input.current?.focus()
    const at = input.current?.selectionStart ?? draft.text.length
    edit({ ...withMention(draft.text, at), parts: draft.parts })
  },
  command: () => {
    input.current?.focus()
    edit({ ...withCommand(draft.text), parts: draft.parts })
  },
})

/** The message as the window beside it reaches it: sent, or shown with the caret in its field.
 *  Returned: a number that grows each time it is shown, its comments lit then. */
function useReached(
  key: string,
  input: RefObject<HTMLTextAreaElement | null>,
  send: () => Sent | null,
): number {
  const [lit, setLit] = useState(0)
  useMessageWays(key, {
    send,
    show: () => {
      offerCaret(input.current)
      setLit((value) => value + 1)
    },
  })
  return lit
}

export function useComposer(session: SessionView, options: ComposerOptions) {
  const host = useHost()
  const input = useRef<HTMLTextAreaElement>(null)
  const [sent, setSent] = useState(0)
  const { draft, update, clear } = useDraft(session.id, input)
  const suggest = useSuggest(session.commands)
  const implicit = useImplicit(options.implicitContext)
  const caret = useCaret(input, draft)

  const busy = BUSY[session.turn.state]
  const parts = draftParts(draft, implicit.included ? implicit.ref : null)
  const way = useAttaching(session.id, () => send())
  const going = way.files.length > 0
  const ready = (parts.length > 0 || going) && session.open === 'live' && !way.waiting
  const stops = busy && parts.length === 0 && !going
  const edit = (next: Draft & { caret: number }) => {
    caret.current = next.caret
    update((now) => ({ ...now, text: next.text, parts: next.parts }))
    suggest.refresh(next.text, next.caret)
  }
  const send = (): Sent | null => {
    if (!ready) return null
    if (going) return (way.wait(), 'later')
    feelTouch('send')
    host.post({ type: 'prompt', session: session.id, key: newPromptKey(), parts })
    setSent((value) => value + 1)
    clear()
    implicit.reset()
    suggest.close()
    return busy ? 'later' : 'now'
  }
  const lit = useReached(session.id, input, send)
  const stop = () => host.post({ type: 'cancel', session: session.id })
  const { pick, toLevel } = useRowPicks(suggest, draft, edit)
  const onKeyDown = keyHandler({
    suggest,
    pick,
    open: (index) => pick(index, 'open'),
    back: () => toLevel({ type: 'back' }),
    send,
    openModel: options.openModel,
    enterSends: options.enterSends,
    takeChip: () => (draft.parts.length === 0 ? false : (update(dropLast), true)),
    stops,
    stop,
  })
  const { attach, restore, detach: rawDetach } = draftEdits(update, input)
  const stable = useStableActs({
    press: () => (stops ? stop() : send()),
    ...signsOf(input, draft, edit),
    detach: rawDetach,
  })
  return {
    input,
    draft,
    suggest,
    implicit,
    busy,
    ready,
    way,
    stops,
    sent,
    lit,
    pick,
    /** Back to a crumb's level (null: the top), from the breadcrumb. */
    jump: (scope: string | null) => toLevel({ type: 'jump', scope }),
    onKeyDown,
    type: (text: string, at: number) => {
      update((now) => ({ ...now, text }))
      // Refresh during IME composition too: Android keyboards compose whole words until Space.
      suggest.refresh(text, at)
    },
    attach,
    restore,
    ...stable,
  }
}
