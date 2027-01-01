/**
 * The sessions of this computer as the shelf at the edge of the screen has them (`shelf/shelf.tsx`). Those that are at work, ask, or have an answer nobody
 * has read stand there, and the chat the person is at. What an agent asks leave for is answered by two buttons where all of it can be read beside them; any other
 * question unfolds as its chat asks it, and is answered there and then.
 */
import type { Ask, SessionRow, SessionView, ViewState } from '@localix-code/contracts'
import { useMemo } from 'react'

import { svgOf } from '../../controls/session-mark.tsx'
import { Asks } from '../../dock/asks.tsx'
import { useHost } from '../../host.tsx'
import type { UiHost } from '../../host.tsx'
import { askWords } from '../../lib/ask-words.ts'
import { folderName } from '../../lib/paths.ts'
import { BUSY, sessionTitle } from '../../lib/session-facts.ts'
import type { ShelfItem, Standing } from '../../shelf/shelf-item.ts'
import { useAsked } from './spot-asked.ts'
import { saysOf } from './spot-face.ts'
import { shownSession } from './spot-shown.ts'
import type { SpotState } from './spot-state.ts'

/** So many characters are seen whole in the card. */
const WHOLE = 72

type Leave = Extract<Ask, { kind: 'permission' }>

/** What the card says of a question, and the answers to it, where all it asks is seen there; else the question whole. */
function askedIn(
  session: SessionView,
  ask: Ask,
  host: UiHost,
): Pick<ShelfItem, 'says' | 'answers' | 'asks'> {
  const asks = <Asks session={session} />
  if (!('options' in ask)) return { says: 'message' in ask ? ask.message : 'A question', asks }
  const { title, body, files, complete } = askWords(session, ask)
  const says = [title, body].filter((words) => words !== '').join(' ')
  const choice = (of: Leave['options'][number]['choice']) =>
    ask.options.find((option) => option.choice === of)
  const [yes, no] = [choice('allow_once'), choice('reject_once')]
  const isWhole = complete && files.length === 0 && says.length <= WHOLE && !says.includes('\n')
  if (!isWhole || yes === undefined) return { says, asks }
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

/** All of them, each told anew only as something of it changes. */
export function useItems(view: ViewState, state: SpotState): readonly ShelfItem[] {
  const host = useHost()
  const rows = useMemo(() => onEdge(view, state), [view, state])
  // Their words are read here only where the person is to see them.
  const told = useMemo(() => rows.filter(({ is }) => is === 'asks' || is === 'said'), [rows])
  useAsked(told, view)
  return useMemo(() => rows.map((row) => itemOf(row, view, host)), [rows, view, host])
}
