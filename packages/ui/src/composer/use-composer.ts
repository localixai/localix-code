/**
 * The composer's behaviour without its look: the draft (text and chips), the implicit editor
 * chip, the popup, sending (a new idempotency key per prompt, `DraftPart[]` text first), stopping,
 * accepting a row (a mention becomes a chip and its typed `@query` goes; a command is written at
 * the start), the keys, and attaching. `composer.tsx` draws it.
 */
import type { DraftPart, SessionView } from '@localix-code/contracts'
import type { RefObject } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'

import type { Draft } from '../host.tsx'
import { useHost } from '../host.tsx'
import { withCommand, withMention } from '../lib/composer-text.ts'
import { BUSY } from '../lib/session-facts.ts'
import { addParts, draftParts, dropLast, insertParts } from './draft-parts.ts'
import { keyHandler } from './composer-keys.ts'
import { useDraft } from './use-draft.ts'
import { useImplicit } from './use-implicit.ts'
import { useRowPicks } from './use-row-picks.ts'
import { useSuggest } from './use-suggest.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { offerCaret } from '../lib/caret.ts'

/** Puts the caret where an edit left it, once the field shows the edit. */
function useCaret(input: RefObject<HTMLTextAreaElement | null>, draft: Draft) {
  const caret = useRef<number | null>(null)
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
  const ready = parts.length > 0 && session.open === 'live'
  const stops = busy && parts.length === 0
  const edit = (next: Draft & { caret: number }) => {
    caret.current = next.caret
    update(() => ({ text: next.text, parts: next.parts }))
    suggest.refresh(next.text, next.caret)
  }
  const send = () => {
    const key = newPromptKey()
    if (!ready || !key) return
    host.post({ type: 'prompt', session: session.id, key, parts })
    setSent((value) => value + 1)
    clear()
    implicit.reset()
    suggest.close()
  }
  const stop = () => host.post({ type: 'cancel', session: session.id })
  const press = () => (stops ? stop() : send())
  const { pick, toLevel } = useRowPicks(suggest, draft, edit)
  const onKeyDown = keyHandler({
    suggest,
    pick,
    open: (index) => pick(index, 'open'),
    back: () => toLevel({ type: 'back' }),
    send,
    openModel: options.openModel,
    enterSends: options.enterSends,
    takeChip: () => {
      if (draft.parts.length === 0) return false
      update(dropLast)
      return true
    },
    stops,
    stop,
  })
  const type = (text: string, at: number, composing: boolean) => {
    update((now) => ({ ...now, text }))
    if (!composing) suggest.refresh(text, at)
  }
  const { attach, restore, detach } = draftEdits(update, input)
  /** Writes `@` at the caret and opens the popup, from the + menu. */
  const mention = () => {
    input.current?.focus()
    const at = input.current?.selectionStart ?? draft.text.length
    edit({ ...withMention(draft.text, at), parts: draft.parts })
  }
  /** Writes `/` at the start and opens the commands, from the + menu. */
  const command = () => {
    input.current?.focus()
    edit({ ...withCommand(draft.text), parts: draft.parts })
  }
  return {
    input,
    draft,
    suggest,
    implicit,
    busy,
    ready,
    stops,
    sent,
    press,
    pick,
    /** Back to a crumb's level (null: the top), from the breadcrumb. */
    jump: (scope: string | null) => toLevel({ type: 'jump', scope }),
    onKeyDown,
    type,
    attach,
    restore,
    detach,
    mention,
    command,
  }
}
