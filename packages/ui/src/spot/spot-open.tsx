/**
 * The window over another app while it is open, by its face (`spot-face.ts`): the composer a chat has
 * with a few things of its own at its field (`spot-foot.tsx`); one line while the agent works (`spot-line.tsx`),
 * its question under it; and all of the talk, from the beginning of its last answer (`spot-head.tsx` is
 * over it), where a text for the app is drawn as one (`spot-result.tsx`). It is as tall as what it holds.
 */
import type { SessionView, ViewState } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'

import { PanelPage } from '../controls/in-page.tsx'
import type { MenuAsk } from '../controls/menu.tsx'
import { focusAsked } from '../dock/ask-focus.ts'
import { useHost } from '../host.tsx'
import { SessionScreen } from '../session/session-screen.tsx'
import type { Small } from '../slots.tsx'
import { SlotsProvider, useSlots } from '../slots.tsx'
import { onMac } from '../workspace/key-table.ts'
import { keyWords } from '../workspace/keys.ts'
import { dropHandsAsk, handsAskNow, useHandsAsks } from './hands-ask.ts'
import { deedIn } from './deed-words.ts'
import { DEEDS } from './deeds.ts'
import { nativeIn } from './native.ts'
import type { Offers } from './offers.ts'
import { First, Tells } from './spot-first.tsx'
import { SpotCall, useCallFace } from './spot-call.tsx'
import { SpotFold } from './spot-fold.tsx'
import { SpotRow, SpotTools, useOffers } from './spot-foot.tsx'
import type { AnswerNow } from './spot-answer.ts'
import { answeredOf, isDrawnApart, useAnswer, useRead } from './spot-answer.ts'
import type { Face } from './spot-face.ts'
import { faceOf, talkOf } from './spot-face.ts'
import { spotKeys } from './spot-keys.ts'
import { usePictured } from './spot-leaves.ts'
import type { SpotPort } from './spot-port.ts'
import { SpotProject } from './spot-project.tsx'
import { SpotResult } from './spot-result.tsx'
import { namesIn, scopeOf } from './spot-scope.ts'
import { useSessions } from './spot-sessions.tsx'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'
import { readyWords } from './spot-voice.ts'
import type { SpokenCommand } from '../voice/spoken-words.ts'
import type { VoiceAsks } from '../voice/voice-answer.ts'

interface OpenProps {
  readonly state: SpotState
  readonly talk: SpotTalk
  readonly port: SpotPort
  readonly view: ViewState
  /** The question of another chat that stands over it, as it is answered aloud. */
  readonly over: VoiceAsks | null
  /** What goes on in other sessions, while it is small. */
  readonly others: ReactNode
}

/** What the keys bring into the window. */
interface Shows {
  /** The field, in a window that is one line; null, it is there. */
  readonly write: (() => void) | null
  /** The sessions there were. */
  readonly list: () => void
}

/** Return, the arrows and the buttons' numbers while the window is open. */
function useKeys(
  { state, talk }: OpenProps,
  offers: Offers,
  { put }: AnswerNow,
  { write, list }: Shows,
) {
  const host = useHost()
  const { session, asked } = state
  const press = (at: number) => {
    const deed = offers.atHand[at]
    if (deed !== undefined) talk.press(deed)
  }
  useEffect(() =>
    spotKeys(onMac(), {
      empty: () => {
        if (session === null) return true
        const { text, parts } = host.readDraft(session)
        return text.trim() === '' && parts.length === 0
      },
      enter: () => (asked === null ? press(0) : put()),
      deed: press,
      refuse: () => {
        if (session === null || handsAskNow(session) === null) return false
        dropHandsAsk(session)
        return true
      },
      voice: talk.voice.now,
      write,
      anew: talk.anew,
      list,
      leave: talk.leave,
    }),
  )
}

/** The view with the window's chat as it is read, and whether anything is said in it; `isDrawn`, its last answer is
 *  drawn apart. */
function useShown(view: ViewState, session: SessionView | undefined, isDrawn: boolean) {
  const shown = useMemo(() => {
    if (session === undefined) return null
    const all = shownSession(session)
    return { ...all, items: talkOf(all.items, isDrawn) }
  }, [session, isDrawn])
  const state = useMemo(
    () => (shown === null ? view : { ...view, open: { ...view.open, [shown.id]: shown } }),
    [view, shown],
  )
  return { state, says: (shown?.items.length ?? 0) > 0 }
}

function NotYet({ ready, talk }: { readonly ready: boolean; readonly talk: SpotTalk }) {
  return (
    <div className="lx-spot-said">
      <span className="lx-spinner" aria-hidden="true" />
      <span className="lx-spot-doing" role="status">
        {ready ? 'Starting' : 'Waiting for localixd'}
      </span>
      <span className="lx-spot-gap" />
      <SpotFold talk={talk} />
    </div>
  )
}

/** More of a title than the field's one line has room for. */
const TITLE_MOST = 36

/** What a question would be of: a new chat's first line names it, over a chat it is said here. */
function invites(look: SpotState['look'], begun: boolean): string {
  if (look === null) return 'Ask about this app'
  if (!begun) return 'Ask about this'
  const { says } = scopeOf(look)
  const of = says === '' ? look.spot.app.name : says
  return `Ask about ${of.length > TITLE_MOST ? `${of.slice(0, TITLE_MOST).trimEnd()}…` : of}`
}

const speakTitle = (keys: string): string => (keys === '' ? 'Speak' : `Speak (or hold ${keys})`)

/** What the field asks for: a question, what to change in a text, or the next words of a chat. */
function asksOf({ asked, look }: SpotState, { result, busy }: AnswerNow, begun: boolean): string {
  if (asked === null) return invites(look, begun)
  if (busy) return 'Say more…'
  return result === null ? 'Reply…' : 'Say what to change'
}

/** What may be said, a line at a time: what is at hand by its own name until something is asked. */
const hintsOf = (
  { asked, look, native }: SpotState,
  { atHand }: Offers,
  asks: string,
  puts: boolean,
): readonly string[] => [
  asks,
  ...(asked === null ? atHand.map((id) => `Say “${DEEDS[id].label.toLowerCase()}”`) : []),
  ...(look === null || native.length === 0
    ? []
    : [`Say any command of ${look.spot.app.name}’s menu`]),
  puts ? 'Say “insert” to put it in' : 'Say “thanks” to close',
]

/** The composer's place in this window: what its field asks for, and the line under it. */
function Under(props: {
  readonly open: OpenProps
  readonly session: SessionView
  readonly offers: Offers
  readonly answer: AnswerNow
  /** Shows the sessions to choose from. */
  readonly list: () => void
  readonly children: ReactNode
}) {
  const { open, session, offers, answer, list, children } = props
  const { state, talk, port, view } = open
  const host = useHost()
  const slots = useSlots()
  const stop = () => host.post({ type: 'cancel', session: session.id })
  const asks = asksOf(state, answer, session.items.length > 0)
  const line = { state, talk, offers, answer: answeredOf(answer) }
  const { put, copies } = line.answer
  // An answer stands there: "make it shorter" is said of that, and only a button's own name is the button.
  const isRead = answer.said !== '' || answer.result !== null
  // The call's own words are the composer's (`voice/hands-free.ts`).
  const told: { readonly [C in SpokenCommand]?: (() => void) | null } = {
    anew: talk.anew,
    fold: talk.leave,
    before: talk.before,
    list,
    home: talk.goesHome,
    insert: put,
    copy: copies === null ? null : () => void navigator.clipboard.writeText(copies),
    stop,
  }
  const small: Small = {
    asks,
    hints: hintsOf(state, offers, asks, put !== null),
    held: state.held,
    over: open.over,
    told: (command) => {
      const act = told[command]
      act?.()
      return act !== undefined && act !== null
    },
    deed: (text) => {
      const said = deedIn(text, offers.all, isRead)
      if (said !== null) talk.press(said)
      const native = said === null ? nativeIn(text, state.native) : null
      if (native !== null) void talk.native.choose(native)
      return said !== null || native !== null
    },
    presses: talk.controls.named,
    heard: talk.voice.heard,
    fell: talk.voice.fell,
    names: [
      ...offers.atHand.map((id) => DEEDS[id].label),
      ...(state.look === null ? [] : namesIn(state.look)),
    ],
    ready: readyWords(keyWords('open-wing')),
    settings: port.voices,
    speak: speakTitle(keyWords('open-wing')),
    row: <SpotRow {...line} allow={() => port.allow('hears')} />,
    tools: (restore) => (
      <SpotTools
        {...line}
        begun={session.items.length > 0}
        restore={restore}
        project={
          <SpotProject
            now={state.now}
            sessions={view.sessions}
            work={talk.work}
            restore={restore}
          />
        }
      />
    ),
  }
  return <SlotsProvider value={{ ...slots, small }}>{children}</SlotsProvider>
}

/** Whether there is something to read between the first line and the field. Over a question the talk
 *  stands once the person has unfolded it. */
function isReadIn(face: Face, unfolded: boolean, says: boolean): boolean {
  return says && face !== 'works' && (face !== 'asks' || unfolded)
}

/** The keys go to the field as the window opens, and as the field comes back into it. */
function useFocus(turn: string, writes: boolean): void {
  const host = useHost()
  useEffect(() => {
    if (!writes) return undefined
    // A question that stands over the window is what the person has come for.
    const focus = () => {
      if (!focusAsked(document.querySelector('.lx-spot-ask'))) host.signal({ type: 'focus' })
    }
    focus()
    // The keys come to the window after it is drawn, and its web view then takes its first button.
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [host, turn, writes])
}

export function SpotOpen(props: OpenProps) {
  const { state, talk, view } = props
  const { look, asked, session: id, turn } = state
  // The panels are pages of this window (`in-page.tsx`).
  const [page, setPage] = useState<HTMLElement | null>(null)
  const session = id === null ? undefined : view.open[id]
  const offers = useOffers(look)
  const answer = useAnswer(session, state, talk)
  const read = useRead(session, state, answer)
  const [ask, setAsk] = useState<MenuAsk | null>(null)
  const hands = useHandsAsks().has(id ?? '')
  const itself = faceOf({
    asks: hands || (session?.asks.length ?? 0) > 0,
    busy: answer.busy,
    asked: asked !== null,
    open: read.open,
  })
  const face = useCallFace(id, itself)
  useKeys(props, offers, answer, {
    write: face === 'works' ? () => flushSync(read.unfold) : null,
    list: () => setAsk({ asked: () => setAsk(null) }),
  })
  // The words are seen as they are heard: the line opens for them.
  const { unfold } = read
  const opens = state.speaks && face === 'works'
  useEffect(() => {
    if (opens) unfold()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [opens])
  const shown = useShown(view, session, isDrawnApart(state, answer))
  const { result } = answer
  const sessions = useSessions(state, talk, view)
  useFocus(`${id} ${turn}`, session !== undefined && (face === 'fresh' || face === 'answer'))
  const box = usePictured<HTMLDivElement>()
  if (look === null) return null
  return (
    <div ref={box} className="lx-spot-open lx-arrive" data-face={face}>
      <SpotCall open={props} session={session} busy={answer.busy} shown={face === 'call'} />
      {session === undefined ? (
        <NotYet ready={view.connection.phase === 'ready'} talk={talk} />
      ) : (
        <PanelPage value={page}>
          <First
            open={props}
            session={session}
            answer={answer}
            read={read}
            face={face}
            sessions={sessions}
            ask={ask}
          />
          <Under
            open={props}
            session={session}
            offers={offers}
            answer={answer}
            list={() => setAsk({ asked: () => setAsk(null) })}
          >
            <SessionScreen
              state={shown.state}
              id={session.id}
              bare={!isReadIn(face, read.unfolded, shown.says || result !== null)}
              last={result === null ? null : <SpotResult {...answer} result={result} />}
            />
          </Under>
          <Tells face={face} note={state.note} session={session} />
        </PanelPage>
      )}
      <div ref={setPage} className="lx-spot-page" />
    </div>
  )
}
