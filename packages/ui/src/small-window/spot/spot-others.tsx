/**
 * What other sessions of this computer ask, in the open window over other apps (folded, they are all at the edge of the screen, `spot-shelf.tsx`). A
 * question unfolds by itself over the chat, with the title of its session, and is answered there; folded back it waits by its session's mark in the
 * window's first line, and unfolds again by a press. None of it takes a key.
 */
import type { Ask, SessionId, SessionRow, SessionView, ViewState } from '@localix-code/contracts'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { Button, IconButton } from '../../controls/button.tsx'
import { svgOf } from '../../controls/session-mark.tsx'
import { focusAsked, useHasKeys, useYesNoKeys } from '../../dock/ask-focus.ts'
import { Asks } from '../../dock/asks.tsx'
import { useHost } from '../../host.tsx'
import { focusLost } from '../../lib/caret.ts'
import { folderName } from '../../lib/paths.ts'
import { questionSteps } from '../../lib/question-steps.ts'
import { sessionTitle } from '../../lib/session-facts.ts'
import { useVoiceAnswer, yesOrNo } from '../../voice/voice-answer.ts'
import { keyWords } from '../../workspace/keys.ts'
import { askIn, othersAsking, useAsked } from './spot-asked.ts'
import { SessionIcon } from './spot-icon.tsx'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

/** A session that asks. */
export interface Asker {
  readonly id: SessionId
  readonly name: string
  readonly project: string
  readonly row: SessionRow
  readonly svg: string | null
  readonly session: SessionView | undefined
}

const askerOf = (row: SessionRow, { open, connection }: ViewState): Asker => ({
  id: row.id,
  name: sessionTitle(row),
  project: folderName(row.cwd),
  row,
  svg: svgOf(row, connection.harnesses),
  session: open[row.id],
})

/** The question that stands unfolded, and the rest. One thing asks at a time: while the open chat has a question of its own the
 *  others wait by their marks. */
export function useOthers(talk: SpotTalk, view: ViewState, state: SpotState) {
  const { later } = talk.coming
  const folded = useSyncExternalStore(later.subscribe, later.now)
  const [picked, setPicked] = useState<unknown>(null)
  const others = useMemo(() => othersAsking(view, state), [view, state])
  useAsked(others, view)
  // One whose question is not here yet has nothing to say.
  const all = others.filter(({ id }) => askIn(view, id) !== null).map((row) => askerOf(row, view))
  const askOf = ({ id }: Asker): unknown => askIn(view, id)
  const own = state.session === null ? null : askIn(view, state.session)
  const standing = all.filter((each) => !folded.includes(askOf(each)))
  const asks =
    standing.find((each) => askOf(each) === picked) ?? (own === null ? standing[0] : undefined)
  return {
    asks,
    rest: all.filter((each) => each !== asks),
    fold: () => {
      if (asks !== undefined) later.put(askOf(asks))
    },
    unfold: (asker: Asker) => {
      later.takes(askOf(asker))
      setPicked(askOf(asker))
    },
  }
}

/** The ones that wait, by their marks. */
export function OthersAsk(props: {
  readonly all: readonly Asker[]
  readonly unfold: (asker: Asker) => void
}) {
  const { all, unfold } = props
  if (all.length === 0) return null
  return (
    <div className="lx-spot-others" role="group" aria-label="Other sessions ask you">
      {all.map((asker) => (
        <button
          key={asker.id}
          type="button"
          className="lx-spot-small"
          aria-label={`${asker.name}: Asks you`}
          title={`${asker.name}: Asks you`}
          onClick={() => unfold(asker)}
        >
          <SessionIcon of={asker.row} svg={asker.svg} mark="warn" />
        </button>
      ))}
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
    <div {...keys} className="lx-asked-there">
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
export function OtherAsk(props: {
  readonly asker: Asker
  readonly fold: () => void
  readonly talk: SpotTalk
}) {
  const { asker, fold, talk } = props
  const { id, name, project, session } = asker
  const [ask] = session?.asks ?? []
  const keyed = useHasKeys()
  const box = useRef<HTMLElement>(null)
  useKeysBack()
  useEffect(() => {
    // The keys come to the window after it is drawn, and its web view then takes its first button.
    const takes = () => void focusAsked(box.current)
    window.addEventListener('focus', takes)
    return () => window.removeEventListener('focus', takes)
  }, [box])
  const open = () => talk.pick(id)
  const card =
    session !== undefined && ask !== undefined && isPressed(ask) ? (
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
    >
      <div className="lx-spot-work">
        <button type="button" className="lx-spot-work-open" onClick={open}>
          <SessionIcon of={asker.row} svg={asker.svg} mark="warn" />
          <span className="lx-spot-app">{name}</span>
          <span className="lx-spot-note" title={project}>
            {project}
          </span>
        </button>
        <IconButton icon="minus" size="sm" label="Fold" onClick={fold} />
      </div>
      {card}
      {keyed ? null : (
        <p className="lx-spot-keys">{keyWords('open-small')} to answer with the keyboard</p>
      )}
    </section>
  )
}
