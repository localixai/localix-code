/**
 * The small window folded (`shelf/shelf.tsx`): the sessions of this computer at the edge of the screen. Those that are at work, ask, or have an answer nobody has read stand there, and the
 * chat the person is at. A session that has something for them looks out by itself. What an agent asks leave for is answered from the
 * card only where all of it can be read there; any other question, and one with more than a yes and a no to it, opens its chat.
 */
import type { Ask, SessionRow, SessionView, ViewState } from '@localix-code/contracts'
import { useCallback, useMemo, useRef } from 'react'

import { svgOf } from '../../controls/session-mark.tsx'
import { useHost } from '../../host.tsx'
import type { UiHost } from '../../host.tsx'
import { askWords } from '../../lib/ask-words.ts'
import { usePreferences } from '../../lib/preferences.ts'
import { folderName } from '../../lib/paths.ts'
import { BUSY, sessionTitle } from '../../lib/session-facts.ts'
import { Shelf } from '../../shelf/shelf.tsx'
import type { Part } from '../../shelf/shelf-room.ts'
import type { OnCall, ShelfItem, Standing } from '../../shelf/shelf-item.ts'
import { CallClock, phaseOf, useVoiceOf } from '../../voice/call-parts.tsx'
import { endCall, holdCall, useCallNow } from '../../voice/call.ts'
import { useAsked } from './spot-asked.ts'
import { saysOf } from './spot-face.ts'
import type { SpotPort } from './spot-port.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'
import type { SpotTalk } from './spot-talk.ts'

/** So many characters are seen whole in the card. */
const WHOLE = 72

type Leave = Extract<Ask, { kind: 'permission' }>

/** What the card says of a question, and the answers to it, where all it asks is seen there. */
function askedIn(
  session: SessionView,
  ask: Ask,
  host: UiHost,
): Pick<ShelfItem, 'says' | 'answers'> {
  if (!('options' in ask)) return { says: 'message' in ask ? ask.message : 'Asks you' }
  const { title, body, files, complete } = askWords(session, ask)
  const says = [title, body].filter((words) => words !== '').join(' ')
  const choice = (of: Leave['options'][number]['choice']) =>
    ask.options.find((option) => option.choice === of)
  const [yes, no] = [choice('allow_once'), choice('reject_once')]
  const isWhole = complete && files.length === 0 && says.length <= WHOLE && !says.includes('\n')
  if (!isWhole || yes === undefined) return { says }
  const say = (is: boolean) => {
    const option = is ? yes : no
    const answer =
      option === undefined
        ? ({ kind: 'cancel' } as const)
        : ({ kind: 'option', option: option.id } as const)
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer })
  }
  return { says, answers: { yes: 'Allow', say } }
}

const standingOf = ({ id, turn }: SessionRow, unread: ReadonlySet<string>): Standing =>
  turn === 'waiting' ? 'asks' : BUSY[turn] ? 'works' : unread.has(id) ? 'said' : 'rests'

/** The sessions that stand there: what goes on, waits or came, and the one the person is at, the last they wrote in first. */
export function onEdge(
  { sessions }: Pick<ViewState, 'sessions'>,
  { unread, current }: Pick<SpotState, 'unread' | 'current'>,
): readonly (SessionRow & { readonly is: Standing })[] {
  return sessions
    .map((row) => ({ ...row, is: standingOf(row, unread) }))
    .filter(({ id, is }) => is !== 'rests' || id === current)
    .toSorted((one, other) => other.orderAt - one.orderAt)
}

/** What each of them says and what can be done there. */
function itemOf(
  { is, ...row }: ReturnType<typeof onEdge>[number],
  view: ViewState,
  host: UiHost,
): ShelfItem {
  const session = Object.values(view.open).find(({ id }) => id === row.id)
  const [ask] = session?.asks ?? []
  const last = session === undefined ? null : saysOf(shownSession(session).items)
  const item = {
    id: row.id,
    name: sessionTitle(row),
    is,
    says: last ?? folderName(row.cwd),
    led: { of: row, svg: svgOf(row, view.connection.harnesses) },
  }
  if (is === 'works') return { ...item, stop: () => host.post({ type: 'cancel', session: row.id }) }
  return is === 'asks' && session !== undefined && ask !== undefined
    ? { ...item, ...askedIn(session, ask, host) }
    : item
}

/** The call as the shelf shows it; the microphone is the chat's own, which tells what is heard. */
function useOnCall(view: ViewState, talk: SpotTalk): OnCall | null {
  const call = useCallNow()
  const session = call === null ? undefined : view.open[call.session]
  const dictation = talk.voice.now()?.dictation ?? null
  const voice = useVoiceOf(dictation)
  return useMemo(() => {
    if (call === null) return null
    const row = view.sessions.find(({ id }) => id === call.session)
    const busy = session !== undefined && BUSY[session.turn.state]
    const phase = phaseOf(call, busy, voice.isListening)
    const answer = session === undefined ? null : saysOf(shownSession(session).items)
    const isHeard = voice.words !== '' && !call.held
    return {
      of: call.session,
      name: row === undefined ? 'On a call' : sessionTitle(row),
      phase,
      clock: <CallClock call={call} />,
      says: call.held ? '' : isHeard ? voice.words : phase === 'speaks' ? (answer ?? '') : '',
      isHeard,
      hold: () => holdCall(!call.held),
      end: endCall,
      ...(dictation === null ? {} : { loud: dictation.onLoud }),
    }
  }, [call, session, view.sessions, voice, dictation])
}

export function SpotShelf(props: {
  readonly state: SpotState
  readonly talk: SpotTalk
  readonly port: SpotPort
  readonly view: ViewState
}) {
  const { state, talk, port, view } = props
  const host = useHost()
  const { smallEdge } = usePreferences()
  const rows = useMemo(() => onEdge(view, state), [view, state])
  // Their words are read here only where the person is to see them.
  const told = useMemo(() => rows.filter(({ is }) => is === 'asks' || is === 'said'), [rows])
  useAsked(told, view)
  const items = useMemo(() => rows.map((row) => itemOf(row, view, host)), [rows, view, host])
  const box = useRef<HTMLDivElement>(null)
  const draws = useCallback(
    (parts: readonly Part[]) => {
      const { left = 0, top = 0 } = box.current?.getBoundingClientRect() ?? {}
      port.parts(parts.map((part) => ({ ...part, x: left + part.x, y: top + part.y })))
    },
    [port],
  )
  return (
    <div ref={box}>
      <Shelf
        draws={draws}
        items={items}
        edge={smallEdge}
        pick={talk.pick}
        open={() => port.open(true)}
        call={useOnCall(view, talk)}
        news={view.settings.notifications === 'off' ? null : state.came}
      />
    </div>
  )
}
