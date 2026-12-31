/**
 * The window folded into the corner of the screen, and the talks that go on in it.
 * It is always there and small: its own button, and before it the pictures of the apps something goes on
 * in, each with how its talk stands. The pointer that rests on it unfolds the window (`spot-coming.ts`). For a moment
 * as a talk ends they are a line each, with what was said and the way to put it away. A press brings that app
 * in front with its talk. A question unfolds by itself over the rest, to be answered from any app,
 * folds back where it can wait, and unfolds again by a press. So does one of a chat that is in no app
 * (`spot-asked.ts`), by its own title. None of it takes a key.
 */
import type { Ask, SessionId, SessionRow, SessionView, ViewState } from '@localix-code/contracts'
import type { PointerEvent } from 'react'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import type { Marks, SessionMarkProps } from '../controls/session-mark.tsx'
import { marksOf, picturesOf } from '../controls/session-mark.tsx'
import { focusAsked, useHasKeys, useYesNoKeys } from '../dock/ask-focus.ts'
import { Asks } from '../dock/asks.tsx'
import { useHost } from '../host.tsx'
import { focusLost, typingIn } from '../lib/caret.ts'
import { folderName } from '../lib/paths.ts'
import { questionSteps } from '../lib/question-steps.ts'
import { sessionTitle, stopWords } from '../lib/session-facts.ts'
import { useVoiceAnswer, yesOrNo } from '../voice/voice-answer.ts'
import { keyWords, withKeys } from '../workspace/keys.ts'
import type { Mark } from './app-icon.tsx'
import { AppIcon, SessionIcon } from './app-icon.tsx'
import type { HandsAsk } from './hands-ask.ts'
import { useHandsAsks } from './hands-ask.ts'
import { HandsAsked } from './hands-asked.tsx'
import { askIn, othersAsking, useAsked } from './spot-asked.ts'
import { saysOf } from './spot-face.ts'
import { usePictured } from './spot-leaves.ts'
import type { SpotPort } from './spot-port.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotState, Work } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

/** One of the stack, with what its line needs of its session. */
export interface Stood {
  readonly id: SessionId
  /** The app it is in, by its name; of one that is in none, its title. */
  readonly name: string
  /** What it is at in an app; null, it is in none and only asks. */
  readonly work: Work | null
  /** What leads it where it is in none. */
  readonly led: SessionMarkProps
  readonly session: SessionView | undefined
  readonly hands: HandsAsk | null
  readonly mark: Mark | null
  /** How it stands, in a word or two. */
  readonly is: string
  /** What its agent said last; until it does, how it stands. */
  readonly says: string
}

/** In an app, that is what it is known by. */
const UNLED: SessionMarkProps = { of: undefined, svg: null, picture: null }

/** How a talk stands: a question first, since the agent waits for it. */
function stoodOf(work: Work, session: SessionView | undefined, hands: HandsAsk | null): Stood {
  const all = { id: work.session, name: work.app.name, work, led: UNLED, session, hands }
  if (hands !== null || (session?.asks.length ?? 0) > 0)
    return { ...all, mark: 'warn', is: 'Asks you', says: 'Asks you' }
  const last = session === undefined ? null : saysOf(shownSession(session).items)
  if (work.ended) {
    const is = stopWords(session?.turn.stopReason ?? null) ?? 'Done'
    return {
      ...all,
      mark: work.seen ? null : 'check',
      is,
      says: is === 'Done' ? (last ?? is) : is,
    }
  }
  return { ...all, mark: 'spinner', is: 'Working', says: last ?? 'Working' }
}

/** A chat that is in no app asks, in the project it is of. */
const askerOf = (row: SessionRow, session: SessionView | undefined, marks: Marks): Stood => ({
  id: row.id,
  name: sessionTitle(row),
  work: null,
  led: { of: row, ...picturesOf(row, marks) },
  session,
  hands: null,
  mark: 'warn',
  is: 'Asks you',
  says: folderName(row.cwd) || 'Asks you',
})

/** The stack as it is drawn: the question that stands unfolded, and the rest. */
export function useStack(
  works: readonly Work[],
  { talk, view, state }: { talk: SpotTalk; view: ViewState; state: SpotState },
) {
  const hands = useHandsAsks()
  const { later } = talk.coming
  const folded = useSyncExternalStore(later.subscribe, later.now)
  const [picked, setPicked] = useState<unknown>(null)
  // oxlint-disable-next-line react-hooks/exhaustive-deps
  const others = useMemo(() => othersAsking(view, state), [view, state, hands])
  useAsked(others, view)
  const handsOf = (id: string) => hands.get(id) ?? null
  const all = [
    ...works.map((work) => stoodOf(work, view.open[work.session], handsOf(work.session))),
    // One whose question is not here yet has nothing to say.
    ...others
      .filter(({ id }) => askIn(view, id) !== null)
      .map((row) => ({
        ...askerOf(row, view.open[row.id], marksOf(view)),
        hands: handsOf(row.id),
      })),
  ]
  const askOf = ({ id }: Stood): unknown => askIn(view, id)
  const standing = all.filter((each) => each.mark === 'warn' && !folded.includes(askOf(each)))
  const asks = standing.find((each) => askOf(each) === picked) ?? standing[0]
  return {
    asks,
    rest: all.filter((each) => each !== asks),
    fold: () => {
      if (asks !== undefined) later.put(askOf(asks))
    },
    unfold: (stood: Stood) => {
      later.takes(askOf(stood))
      setPicked(askOf(stood))
    },
  }
}

interface StackProps {
  readonly talk: SpotTalk
  readonly port: SpotPort
}

interface RestProps extends StackProps {
  /** Shows a question that was folded. */
  readonly unfold: (stood: Stood) => void
}

/** A press on one of the stack: its question, to be answered from here, else its app with its talk. */
const opens =
  ({ talk, unfold }: RestProps, stood: Stood) =>
  (): void =>
    stood.mark === 'warn' ? unfold(stood) : goes(talk, stood)

/** To the talk itself: the app it is in, with the window over it; one that is in none, over the app in front. */
const goes = (talk: SpotTalk, { id, work }: Stood): void =>
  work === null ? talk.pick(id) : talk.bring(work)

interface NameProps {
  readonly stood: Stood
  readonly port: SpotPort
}

const Picture = ({ stood: { work, led, mark }, port }: NameProps) =>
  work === null ? (
    <SessionIcon {...led} mark={mark} />
  ) : (
    <AppIcon app={work.app} desk={work.desk} port={port} mark={mark} />
  )

function Name({ stood, port }: NameProps) {
  const { name, says } = stood
  return (
    <>
      <Picture stood={stood} port={port} />
      <span className="lx-spot-app">{name}</span>
      <span className="lx-spot-note" title={says}>
        {says}
      </span>
    </>
  )
}

function StackLine({ stood, ...props }: RestProps & { readonly stood: Stood }) {
  const host = useHost()
  const { talk, port } = props
  const { work, name } = stood
  const end = (ended: Work) => {
    if (!ended.ended) host.post({ type: 'cancel', session: ended.session })
    talk.dismiss(ended)
  }
  return (
    <div className="lx-spot-work">
      <button type="button" className="lx-spot-work-open" onClick={opens(props, stood)}>
        <Name stood={stood} port={port} />
      </button>
      {work === null ? null : (
        <IconButton
          icon={work.ended ? 'cross' : 'stop'}
          size="sm"
          label={`${work.ended ? 'Close' : 'Stop'} ${name}`}
          onClick={() => end(work)}
        />
      )}
    </div>
  )
}

/** The rest of the stack: the apps' pictures, or a line for each. */
export function SpotStack({
  all,
  lines,
  ...props
}: RestProps & { readonly all: readonly Stood[]; readonly lines: boolean }) {
  if (all.length === 0) return null
  return (
    <div
      className="lx-spot-stack"
      data-lines={lines || undefined}
      role="group"
      aria-label="Sessions in other apps"
    >
      {all.map((stood) =>
        lines ? (
          <StackLine key={stood.id} stood={stood} {...props} />
        ) : (
          <button
            key={stood.id}
            type="button"
            className="lx-spot-small"
            aria-label={`${stood.name}: ${stood.is}`}
            title={`${stood.name}: ${stood.says}`}
            onClick={opens(props, stood)}
          >
            <Picture stood={stood} port={props.port} />
          </button>
        ),
      )}
    </div>
  )
}

/** The window folded into its corner: what goes on in other apps, and the button that opens it over
 *  the app in front, always the last one in the corner. `lines`: one of them has just ended. */
export function SpotFolded(
  props: RestProps & { readonly all: readonly Stood[]; readonly lines: boolean },
) {
  const { all, lines, port } = props
  return (
    <div className="lx-spot-folded" data-lines={(lines && all.length > 0) || undefined}>
      <SpotStack {...props} />
      <IconButton
        icon="wing"
        label="Open Wing"
        title={withKeys('Open Wing', 'open-wing')}
        onClick={() => port.open(null, true)}
      />
    </div>
  )
}

/** One that is to be written to: the way to its own window. */
function Elsewhere(props: {
  readonly says: string
  readonly open: () => void
  readonly fold: () => void
}) {
  const { says, open, fold } = props
  useVoiceAnswer(yesOrNo(open, fold))
  const keys = useYesNoKeys<HTMLDivElement>(open, fold)
  return (
    <div {...keys} className="lx-hands-asked">
      <span className="lx-spot-words">{says === '' ? 'A question' : says}</span>
      <Button small look="ink" hint="⏎" onClick={open}>
        Answer
      </Button>
    </div>
  )
}

/** Whether it is answered by presses alone: a leave, or questions with answers to choose from. */
const isPressed = (ask: Ask): boolean =>
  'options' in ask || ('fields' in ask && questionSteps(ask.fields) !== null)

/** Once it is answered the keys go back to the field of the window under it. */
function useKeysBack(): void {
  const host = useHost()
  useEffect(
    () => () => {
      if (focusLost()) host.signal({ type: 'focus' })
    },
    [host],
  )
}

/** A question from another app or chat: what is answered by a press is answered here; one that is to be
 *  written to, in its own window, which has the keys. */
export function StackAsk({
  stood,
  alone,
  fold,
  talk,
  port,
}: StackProps & {
  readonly stood: Stood
  /** No window is open under it. */
  readonly alone: boolean
  readonly fold: () => void
}) {
  const { name, session, hands } = stood
  const [ask] = session?.asks ?? []
  const keyed = useHasKeys()
  const box = usePictured<HTMLElement>()
  useKeysBack()
  useEffect(() => {
    // The keys come to the window after it is drawn, and its web view then takes its first button.
    const takes = () => void focusAsked(box.current)
    window.addEventListener('focus', takes)
    return () => window.removeEventListener('focus', takes)
  }, [box])
  const open = () => goes(talk, stood)
  // The folded window has no keys: words of the person's own are written in the open one.
  const writes = (event: PointerEvent) => {
    if (!alone || !(event.target instanceof Element) || !typingIn(event.target)) return
    event.preventDefault()
    open()
  }
  const card =
    hands !== null ? (
      <HandsAsked ask={hands} />
    ) : session !== undefined && ask !== undefined && isPressed(ask) ? (
      <Asks session={session} />
    ) : (
      <Elsewhere
        says={ask !== undefined && 'message' in ask ? ask.message : ''}
        open={open}
        fold={fold}
      />
    )
  return (
    <section
      ref={box}
      className="lx-spot-ask lx-arrive"
      aria-label={`${name} asks you`}
      data-keyed={keyed || undefined}
      onPointerDownCapture={writes}
    >
      <div className="lx-spot-work">
        <button type="button" className="lx-spot-work-open" onClick={open}>
          <Name stood={stood} port={port} />
        </button>
        <IconButton icon="minus" size="sm" label="Fold" onClick={fold} />
      </div>
      {card}
      {keyed ? null : (
        <p className="lx-spot-keys">{keyWords('open-wing')} to answer with the keyboard</p>
      )}
    </section>
  )
}
