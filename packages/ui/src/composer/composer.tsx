/**
 * The composer: the focused editor offered as implicit context over the field, the field that
 * grows with the message, what is attached standing among its words (`composer-field.tsx`), the
 * `@` and `/` popup, and the toolbar under it (`toolbar.tsx`). Sending while a turn runs queues the prompt (localixd
 * holds it). Enter sends and Shift+Enter breaks a line, or Cmd/Ctrl+Enter sends, by the person's
 * setting. Pasted images attach; a drop anywhere on the screen attaches through the composer's
 * handle (`composer-handle.tsx`, `drop-zone.tsx`), as the new chat's start rows write through it.
 * The frame's top holds the strips about the session's live work (`head`), and a question to the
 * person takes the field's place (`instead`). The behaviour is `use-composer.ts`; this draws it.
 */
import type { DraftPart, HarnessView, SessionView, SettingsView } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { useOncePanelGone } from '../controls/in-page.tsx'
import { entryId } from '../controls/option-list.tsx'
import { useHost } from '../host.tsx'
import { useSlots } from '../slots.tsx'
import { Icon } from '../icons/icon.tsx'
import { AskLaterProvider } from './ask-later.ts'
import type { FolderSlot } from './folder-button.tsx'
import type { DraftSlot } from './toolbar.tsx'
import { useHandsAsks } from '../spot/hands-ask.ts'
import { HandsAsked } from '../spot/hands-asked.tsx'
import { ComposerField } from './composer-field.tsx'
import { useComposerHandle } from './composer-handle.tsx'
import { useKeysHome } from './keys-home.ts'
import { OfferedRow } from './offered-row.tsx'
import type { FieldRef } from './use-draft.ts'
import { SuggestPopup } from './suggest-popup.tsx'
import { Toolbar } from './toolbar.tsx'
import { useComposer } from './use-composer.ts'
import { CallStrip } from '../voice/call-strip.tsx'
import { useHandsFree } from '../voice/hands-free.ts'
import { VoiceAnswerProvider } from '../voice/voice-answer.ts'
import { VoiceAsked } from '../voice/voice-asked.tsx'
import { VoiceEdge } from '../voice/voice-edge.tsx'
import { useVoiceAround } from '../voice/voice-around.ts'
import { offerCaret } from '../lib/caret.ts'
import { useCoarse } from '../lib/screen.ts'
import { entersSend } from './composer-keys.ts'

export interface ComposerProps {
  readonly session: SessionView
  readonly settings: SettingsView
  readonly harnesses: readonly HarnessView[]
  /** A new chat: its options may still be loading. */
  readonly draft?: DraftSlot | undefined
  /** The new chat's folder, when the workspace has several. */
  readonly folder?: FolderSlot | undefined
  /** Strips in the frame's top: the plan, the agents, the work in the background. */
  readonly head?: ReactNode
  /**
   * A question waiting on the person: it takes the field's place at once, and only while a message
   * is half written here does it wait in a strip over it.
   */
  readonly ask?: ReactNode
  readonly askCount?: number
  /**
   * What takes the field's place unconditionally (such as an opened subagent panel).
   */
  readonly instead?: ReactNode
}

function AskWaitingStrip(props: { readonly count: number; readonly review: () => void }) {
  const label = props.count === 1 ? 'Question waiting' : `${props.count} questions waiting`
  return (
    <div className="lx-ask-strip" role="status">
      <Icon name="warn" size={14} className="lx-ask-strip-icon" />
      <span className="lx-ask-strip-label">{label}</span>
      <button type="button" className="lx-link-button" onClick={props.review}>
        Review
      </button>
    </div>
  )
}

function useAskDefer(
  askCount: number,
  sent: number,
  activeTyping: boolean,
): { readonly deferred: boolean; readonly setDeferred: (value: boolean) => void } {
  const [deferred, setDeferred] = useState(false)
  const prevAsks = useRef(askCount)
  const prevSent = useRef(sent)
  let next = deferred
  if (askCount === 0) {
    if (deferred) setDeferred(false)
    next = false
  } else if (prevAsks.current === 0 && activeTyping) {
    if (!deferred) setDeferred(true)
    next = true
  } else if (sent !== prevSent.current && deferred) {
    setDeferred(false)
    next = false
  }
  prevAsks.current = askCount
  prevSent.current = sent
  return { deferred: next, setDeferred }
}

/** What stands in the field's place: a question, one of the agent's hands in an app first, else what the chat has there; `waits`: a question
 *  that is put off. The small window has no room for both, and gives the words back after. */
function useStanding(
  session: string,
  { ask: asked, askCount = 0, instead }: Pick<ComposerProps, 'ask' | 'askCount' | 'instead'>,
  sent: number,
  /** The person is in the middle of a message, by the keys or aloud. */
  begun: boolean,
) {
  const { small } = useSlots()
  const hands = useHandsAsks().get(session)
  const ask = hands === undefined ? asked : <HandsAsked ask={hands} />
  const { deferred, setDeferred } = useAskDefer(askCount, sent, small === undefined && begun)
  const later = useCallback(() => setDeferred(true), [setDeferred])
  const isAsked = Boolean(ask) && !deferred
  return {
    stands: isAsked ? ask : instead,
    waits: Boolean(ask) && deferred && !instead,
    later: isAsked ? later : null,
    review: () => setDeferred(false),
  }
}

const isWritten = (draft: {
  readonly text: string
  readonly parts: readonly DraftPart[]
}): boolean => draft.text.trim() !== '' || draft.parts.length > 0

/** Gives the field its caret back once what stood in its place is gone, at once where the person
 *  asked to write there; the returned call is that asking. */
function useRestoreOnClear(active: boolean, field: FieldRef): () => void {
  const stood = useRef(active)
  const asked = useRef(false)
  useEffect(() => {
    if (stood.current && !active) {
      if (asked.current) field.current?.focus()
      else offerCaret(field.current)
      asked.current = false
    }
    stood.current = active
  }, [active, field])
  return useCallback(() => {
    asked.current = true
  }, [])
}

/** The `@` and `/` list over the field, while it is open. */
function Suggestions(props: {
  readonly c: ReturnType<typeof useComposer>
  readonly idPrefix: string
}) {
  const { suggest, pick, jump } = props.c
  if (!suggest.open) return null
  return (
    <SuggestPopup
      open={suggest.open}
      active={suggest.active}
      setActive={suggest.setActive}
      pick={pick}
      jump={jump}
      idPrefix={props.idPrefix}
    />
  )
}

/** What stands in the field's place, the strips over it staying; `later` puts a question off, where
 *  the chat has room for a strip that says so. */
function Instead(props: {
  readonly head: ReactNode
  readonly later: (() => void) | null
  readonly place: (node: Element | null) => void
  readonly children: ReactNode
}) {
  const { small } = useSlots()
  return (
    <div ref={props.place} className="lx-composer" data-instead="">
      {props.head}
      <AskLaterProvider value={small === undefined ? props.later : null}>
        {props.children}
      </AskLaterProvider>
    </div>
  )
}

type Composing = ReturnType<typeof useComposer>

/** What shows that somebody is heard: the light round the composer, and the call they are on. */
const Heard = (props: Parameters<typeof VoiceEdge>[0] & Parameters<typeof CallStrip>[0]) => (
  <>
    <VoiceEdge voice={props.voice} place={props.place} />
    <CallStrip
      covered={props.covered}
      busy={props.busy}
      session={props.session}
      voice={props.voice}
    />
  </>
)

/** What is said in it: the voice of its microphone, or of a call with its agent. */
function useHeard(
  { session, draft }: ComposerProps,
  c: Composing,
  { covered, place }: { readonly covered: boolean; readonly place: Element | null },
) {
  useVoiceAround(c.voice, covered, session.id)
  const { id, items, turn } = session
  const written = isWritten(c.draft)
  const halted = turn.stopReason === 'cancelled'
  const fresh = draft !== undefined
  const known = session.open === 'live'
  return useHandsFree({
    ...c,
    session: id,
    fresh,
    items,
    known,
    written,
    covered,
    place,
    turn,
    halted,
  })
}

export function Composer(props: ComposerProps) {
  const { session, settings, harnesses, draft, folder, head, askCount = 0, instead } = props
  const { small } = useSlots()
  const host = useHost()
  const prefix = useId()
  const [modelOpen, setModelOpen] = useState(false)
  const touch = useCoarse()
  const c = useComposer(session, {
    enterSends: entersSend(settings.enterSends, touch),
    implicitContext: settings.implicitContext,
    openModel: () => setModelOpen(true),
  })
  const { stands, waits, later, review } = useStanding(
    session.id,
    { ask: props.ask, askCount, instead },
    c.sent,
    isWritten(c.draft) || (c.voice.phase !== 'idle' && !c.voice.waits()),
  )
  const restore = useOncePanelGone(useCallback(() => offerCaret(c.field.current), [c.field]))
  const write = useRestoreOnClear(Boolean(stands), c.field)
  useKeysHome(c.field)
  const covered = Boolean(stands)
  const [place, setPlace] = useState<Element | null>(null)
  const free = useHeard(props, c, { covered, place })
  useComposerHandle({
    write,
    mention: c.mention,
    command: c.command,
    attach: (parts) => (c.attach(parts), restore()),
    restore: c.restore,
    model: () => setModelOpen(true),
  })
  const open = c.suggest.open
  const activeId = open && open.items.length > 0 ? entryId(prefix, c.suggest.active) : undefined
  if (stands) {
    return (
      <Instead head={head} later={later} place={setPlace}>
        <VoiceAnswerProvider value={free.setAsks}>{stands}</VoiceAnswerProvider>
        <Heard covered={covered} busy={c.busy} session={session.id} voice={c.voice} place={place} />
        <VoiceAsked {...free} voice={c.voice} foot={small !== undefined} />
      </Instead>
    )
  }
  return (
    <div ref={setPlace} className="lx-composer">
      {head}
      <Heard covered={covered} busy={c.busy} session={session.id} voice={c.voice} place={place} />
      {waits ? <AskWaitingStrip count={askCount} review={review} /> : null}
      <Suggestions c={c} idPrefix={prefix} />
      <OfferedRow implicit={c.implicit} parts={c.draft.parts} post={host.post} />
      <ComposerField
        c={c}
        commands={session.commands}
        activeId={activeId}
        underWay={session.items.length > 0}
      />
      {small?.row}
      <Toolbar
        session={session}
        harnesses={harnesses}
        settings={settings}
        mention={c.mention}
        command={c.command}
        modelOpen={modelOpen}
        setModelOpen={setModelOpen}
        restore={restore}
        draft={draft}
        folder={folder}
        voice={c.voice}
        stop={c.stops}
        queues={c.busy && c.ready}
        ready={c.ready}
        sent={c.sent}
        press={c.press}
      />
    </div>
  )
}
