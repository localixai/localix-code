/**
 * The window over another app while it is open, by its face (`spot-face.ts`): the composer a chat has
 * with a few things of its own at its field (`spot-foot.tsx`); one line while the agent works (`spot-line.tsx`),
 * its question under it; and all of the talk, from the beginning of its last answer (`spot-head.tsx` is
 * over it). It is as tall as what it holds.
 */
import type { SessionView, ViewState } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'

import { PanelPage } from '../../controls/in-page.tsx'
import type { MenuAsk } from '../../controls/menu.tsx'
import { focusAsked } from '../../dock/ask-focus.ts'
import { useHost } from '../../host.tsx'
import { SessionScreen } from '../../session/session-screen.tsx'
import type { Small } from '../../slots.tsx'
import { SlotsProvider, useSlots } from '../../slots.tsx'
import type { SpokenCommand } from '../../voice/spoken-words.ts'
import { allowHearing } from '../../voice/microphone-leave.ts'
import type { VoiceAsks } from '../../voice/voice-answer.ts'
import { onMac } from '../../workspace/key-table.ts'
import { keyWords } from '../../workspace/keys.ts'
import type { AnswerNow } from './spot-answer.ts'
import { useAnswer, useRead } from './spot-answer.ts'
import { SpotCall, useCallFace } from './spot-call.tsx'
import type { Face } from './spot-face.ts'
import { faceOf, talkOf } from './spot-face.ts'
import { First, Tells } from './spot-first.tsx'
import { SpotFold } from './spot-fold.tsx'
import { SpotEnded, SpotTools } from './spot-foot.tsx'
import { spotKeys } from './spot-keys.ts'
import { usePictured } from './spot-leaves.ts'
import type { SpotPort } from './spot-port.ts'
import { SpotProject } from './spot-project.tsx'
import { useSessions } from './spot-sessions.tsx'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'
import { readyWords } from './spot-voice.ts'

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

/** The view with the window's chat as it is read, and whether anything is said in it. */
function useShown(view: ViewState, session: SessionView | undefined) {
  const shown = useMemo(() => {
    if (session === undefined) return null
    const all = shownSession(session)
    return { ...all, items: talkOf(all.items) }
  }, [session])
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

const speakTitle = (keys: string): string => (keys === '' ? 'Speak' : `Speak (or hold ${keys})`)

/** What may be said on a call, a line at a time. */
const HINTS = ['Say what to do next', 'Say “thanks” to close'] as const

/** The composer's place in this window: what is said to the window itself, and its own among the tools. */
function Under(props: {
  readonly open: OpenProps
  readonly session: SessionView
  readonly answer: AnswerNow
  /** Shows the sessions to choose from. */
  readonly list: () => void
  readonly children: ReactNode
}) {
  const { open, session, answer, list, children } = props
  const { state, talk, port, view } = open
  const { said } = answer
  const host = useHost()
  const slots = useSlots()
  // The call's own words are the composer's (`voice/hands-free.ts`).
  const told: { readonly [C in SpokenCommand]?: (() => void) | null } = {
    anew: talk.anew,
    fold: talk.leave,
    before: talk.before,
    list,
    home: talk.goesHome,
    copy: said === '' ? null : () => void navigator.clipboard.writeText(said),
    stop: () => host.post({ type: 'cancel', session: session.id }),
  }
  const small: Small = {
    hints: HINTS,
    held: state.held,
    over: open.over,
    told: (command) => {
      const act = told[command]
      act?.()
      return act !== undefined && act !== null
    },
    heard: talk.voice.heard,
    fell: talk.voice.fell,
    ready: readyWords(keyWords('open-small')),
    settings: port.voices,
    speak: speakTitle(keyWords('open-small')),
    row: state.fell === null ? null : <SpotEnded why={state.fell} allow={allowHearing} />,
    tools: (restore) => (
      <SpotTools
        talk={talk}
        answer={answer}
        project={
          session.items.length > 0 ? null : (
            <SpotProject
              now={state.now}
              sessions={view.sessions}
              work={talk.work}
              restore={restore}
            />
          )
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
  const { session: id, turn } = state
  // The panels are pages of this window (`in-page.tsx`).
  const [page, setPage] = useState<HTMLElement | null>(null)
  const session = id === null ? undefined : view.open[id]
  const answer = useAnswer(session, state)
  const read = useRead(session, state, answer)
  const [ask, setAsk] = useState<MenuAsk | null>(null)
  const list = () => setAsk({ asked: () => setAsk(null) })
  const face = useCallFace(
    id,
    faceOf({
      asks: (session?.asks.length ?? 0) > 0,
      busy: answer.busy,
      asked: (session?.items.length ?? 0) > 0,
      open: read.open,
    }),
  )
  useEffect(() =>
    spotKeys(onMac(), {
      voice: talk.voice.now,
      write: face === 'works' ? () => flushSync(read.unfold) : null,
      anew: talk.anew,
      list,
      leave: talk.leave,
    }),
  )
  // The words are seen as they are heard: the line opens for them.
  const { unfold } = read
  const opens = state.speaks && face === 'works'
  useEffect(() => {
    if (opens) unfold()
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [opens])
  const shown = useShown(view, session)
  const sessions = useSessions(state, view)
  useFocus(`${id} ${turn}`, session !== undefined && (face === 'fresh' || face === 'answer'))
  const box = usePictured<HTMLDivElement>()
  return (
    <div ref={box} className="lx-spot-open lx-arrive" data-face={face}>
      <SpotCall
        talk={talk}
        view={view}
        session={session}
        busy={answer.busy}
        shown={face === 'call'}
      />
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
          <Under open={props} session={session} answer={answer} list={list}>
            <SessionScreen
              state={shown.state}
              id={session.id}
              bare={!isReadIn(face, read.unfolded, shown.says)}
            />
          </Under>
          <Tells face={face} session={session} />
        </PanelPage>
      )}
      <div ref={setPage} className="lx-spot-page" />
    </div>
  )
}

/** It beside the shelf, which has the ground: Escape takes it back into that. */
export const SpotBeside = ({ folds, ...open }: OpenProps & { readonly folds: () => void }) => (
  <div className="lx-spot" onKeyDown={(event) => (event.key === 'Escape' ? folds() : undefined)}>
    <SpotOpen {...open} />
  </div>
)
