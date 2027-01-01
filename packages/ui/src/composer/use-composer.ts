/**
 * The composer's behaviour without its look: the draft (words with things standing among them),
 * the implicit editor chip, the popup, sending (a new idempotency key per prompt, `DraftPart[]` in
 * the order they are read), stopping, accepting a row (a mention becomes a chip in the place of its
 * typed `@query`; a command is written at the start), the keys, and attaching. `composer.tsx`
 * draws it.
 */
import type { DraftPart, SessionView } from '@localix-code/contracts'
import { useCallback, useRef, useState } from 'react'

import type { Draft } from '../host.tsx'
import { useHost } from '../host.tsx'
import { slashToken, withCommand, withMention } from '../lib/composer-text.ts'
import { feelTouch } from '../lib/feel.ts'
import { BUSY } from '../lib/session-facts.ts'
import { spaced } from '../voice/words.ts'
import { draftParts, insertParts } from './draft-parts.ts'
import type { Placed } from './draft-text.ts'
import { keyHandler } from './composer-keys.ts'
import { keepSent, sentBefore } from './kept-sent.ts'
import { pastOf, Recall, sentIn } from './recall.ts'
import { useAttaching } from './use-attaching.ts'
import type { DraftChange, DraftState, FieldRef } from './use-draft.ts'
import { useDraft } from './use-draft.ts'
import type { MessageField } from './field/message-field.ts'
import { useImplicit } from './use-implicit.ts'
import { useRowPicks } from './use-row-picks.ts'
import type { Suggest } from './use-suggest.ts'
import { useSuggest } from './use-suggest.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { offerCaret } from '../lib/caret.ts'
import type { Sent } from '../lib/message-ways.ts'
import { useMessageWays } from '../lib/message-ways.ts'
import { useSlots } from '../slots.tsx'
import type { Heeds } from '../voice/use-dictation.ts'
import { useDictation } from '../voice/use-dictation.ts'
import { likelyOf } from '../voice/words.ts'

export interface ComposerOptions {
  readonly enterSends: boolean
  readonly implicitContext: boolean
  /** Cmd/Ctrl+. in the field: opens the model picker. */
  readonly openModel: () => void
}

/** Ref-backed stable callbacks so the toolbar does not re-render on each keystroke. */
function useStableActs(acts: {
  readonly press: () => void
  readonly mention: () => void
  readonly command: () => void
}) {
  const latest = useRef(acts)
  latest.current = acts
  return {
    press: useCallback(() => latest.current.press(), []),
    mention: useCallback(() => latest.current.mention(), []),
    command: useCallback(() => latest.current.command(), []),
  }
}

/** The field's own signs, written from the buttons: an `@` at the caret, a `/` at the start. */
const signsOf = (field: FieldRef, draft: Draft, edit: (next: Placed) => void) => ({
  mention: () => {
    field.current?.focus()
    const at = field.current?.caret().to ?? draft.text.length
    edit({ ...withMention(draft.text, at), parts: draft.parts })
  },
  command: () => {
    field.current?.focus()
    edit({ ...withCommand(draft.text), parts: draft.parts })
  },
})

/** Every part of the two alike: then the ones there stay, and what reads them is not drawn again. */
const sameParts = (a: readonly DraftPart[], b: readonly DraftPart[]): boolean =>
  a.length === b.length && a.every((part, at) => part === b[at])

/** The message as the field has it after the person's edit. */
const typedInto = (message: Draft): DraftChange => {
  return (now) => ({
    ...now,
    text: message.text,
    parts: sameParts(now.parts, message.parts) ? now.parts : message.parts,
  })
}

/** The message as the window beside it reaches it: sent, or shown with the caret in its field.
 *  Returned: a number that grows each time it is shown, its comments lit then. */
function useReached(key: string, field: FieldRef, send: () => Sent | null): number {
  const [lit, setLit] = useState(0)
  useMessageWays(key, {
    send,
    show: () => {
      offerCaret(field.current)
      setLit((value) => value + 1)
    },
  })
  return lit
}

/** The composer's voice; `said` hears each utterance before the message does (`voice/hands-free.ts`). */
function useSpoken({ commands }: SessionView, field: FieldRef, update: DraftState['update']) {
  const { small } = useSlots()
  const said: Heeds['said'] = useRef(() => 'message')
  const fell: Required<Heeds>['fell'] = useRef(() => false)
  const names = () => likelyOf([...(small?.names ?? []), ...commands.map(({ name }) => name)])
  return { said, fell, voice: useDictation(field, update, names, { said, fell }) }
}

/** ↑ and ↓ through this chat's messages, as they are when it is pressed, and this device's. */
function useRecall(
  { items }: SessionView,
  field: FieldRef,
  { draft, update, clear }: DraftState,
  suggest: Suggest,
) {
  const latest = useRef(items)
  latest.current = items
  const [recall] = useState(() => new Recall(() => pastOf(sentIn(latest.current), sentBefore())))
  return {
    step: (to: 'up' | 'down'): boolean => {
      const caret = field.current?.caret()
      const shown = caret === undefined ? null : recall.step(to, draft, caret)
      if (shown === null) return false
      update(() => shown)
      // A command brought back is not being chosen: its list would take the next arrow.
      suggest.close()
      return true
    },
    /** The message has gone: the field is empty, and ↑ brings it back first. */
    sent: () => {
      keepSent(draft)
      recall.forget()
      clear()
    },
  }
}

/** Puts a prompt's parts back, words and all, and the caret after them. */
const restoresIn =
  (field: FieldRef, update: DraftState['update']) =>
  (more: readonly DraftPart[]): void => {
    update((now) => insertParts(now, more))
    offerCaret(field.current)
  }

/** On the same line with what stands there. */
const addsIn =
  (update: DraftState['update']) =>
  (text: string): void =>
    update((now) => ({ ...now, text: now.text + spaced(text, now.text, '') }))

const putsIn = (field: FieldRef, update: DraftState['update']) => ({
  restore: restoresIn(field, update),
  adds: addsIn(update),
})

export function useComposer(session: SessionView, options: ComposerOptions) {
  const host = useHost()
  const field = useRef<MessageField>(null)
  const [sent, setSent] = useState(0)
  const written = useDraft(session.id, field)
  const { draft, update, attach } = written
  const suggest = useSuggest(session.commands)
  const command = slashToken(draft.text, session.commands) !== null
  const implicit = useImplicit(options.implicitContext, command)
  const { voice, said, fell } = useSpoken(session, field, update)
  const recall = useRecall(session, field, written, suggest)
  const busy = BUSY[session.turn.state]
  const parts = draftParts(draft, implicit.included ? implicit.ref : null)
  const way = useAttaching(session.id, () => send())
  const going = way.files.length > 0
  const ready = (parts.length > 0 || going) && session.open === 'live' && !way.waiting
  const stops = busy && parts.length === 0 && !going
  const edit = (next: Placed) => {
    update((now) => ({ ...now, ...next }))
    suggest.refresh(next.text, next.caret)
  }
  const send = (): Sent | null => {
    if (!ready) return null
    if (going) return (way.wait(), 'later')
    feelTouch('send')
    host.post({ type: 'prompt', session: session.id, key: newPromptKey(), parts })
    setSent((value) => value + 1)
    recall.sent()
    implicit.reset()
    suggest.close()
    return busy ? 'later' : 'now'
  }
  const lit = useReached(session.id, field, send)
  const stop = () => host.post({ type: 'cancel', session: session.id })
  const { pick, toLevel } = useRowPicks(suggest, draft, edit)
  const typing = keyHandler({
    suggest,
    pick,
    open: (index) => pick(index, 'open'),
    back: () => toLevel({ type: 'back' }),
    send,
    openModel: options.openModel,
    enterSends: options.enterSends,
    stops,
    stop,
    recall: recall.step,
  })
  const onKeyDown = (event: KeyboardEvent): boolean => voice.key(event) || typing(event)
  const stable = useStableActs({
    press: () => (stops ? stop() : send()),
    ...signsOf(field, draft, edit),
  })
  return {
    id: session.id,
    field,
    draft,
    suggest,
    implicit,
    busy,
    ready,
    way,
    voice,
    said,
    fell,
    send,
    stops,
    sent,
    lit,
    pick,
    /** Back to a crumb's level (null: the top), from the breadcrumb. */
    jump: (scope: string | null) => toLevel({ type: 'jump', scope }),
    onKeyDown,
    type: (message: Draft, at: number) => {
      update(typedInto(message))
      // Refresh during IME composition too: Android keyboards compose whole words until Space.
      suggest.refresh(message.text, at)
    },
    attach,
    ...putsIn(field, update),
    ...stable,
  }
}
