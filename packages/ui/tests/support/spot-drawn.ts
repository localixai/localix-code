/**
 * The window over other apps drawn whole, as its page has it (`small-window/spot/spot-page.tsx`), over a shell that writes down what it is told,
 * with a chat of the window's own and another one that is in no app.
 */
import type { Intent, SessionView, TurnView, ViewState, VoiceView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { act } from 'react'

import { createPageStore } from '../../src/page/store.ts'
import { mountSpot } from '../../src/small-window/spot/spot-page.tsx'
import type { SpotDrawn, SpotPlace, SpotPort } from '../../src/small-window/spot/spot-port.ts'
import { SpotTalk } from '../../src/small-window/spot/spot-talk.ts'
import { NOW, opened, shell } from './spot.ts'

export const known = (of: string) => {
  const id = sessionId(of)
  if (id === null) throw new Error('fixture id rejected')
  return id
}

/** A strip along the right edge of a screen. */
export const PLACE: SpotPlace = { deep: 600, long: 800, middle: 400, dock: 0, notch: null }

/** What another chat asks leave for. */
const LEAVE: SessionView['asks'] = [
  {
    kind: 'permission',
    id: 'ask' as never,
    title: 'Run the tests',
    tool: null,
    options: [
      { id: 'yes', name: 'Yes', choice: 'allow_once' },
      { id: 'no', name: 'No', choice: 'reject_once' },
    ],
  },
]

const chat = (turn: TurnView['state']): SessionView => ({
  id: known('s1'),
  title: 'Cats',
  cwd: '/w/shop',
  harness: null,
  open: 'live',
  turn: { state: turn, since: null, stopReason: null },
  items: [],
  asks: [],
  options: [],
  commands: [],
  plan: [],
  usage: null,
  history: 'complete',
  queue: [],
  queueHeld: null,
  suggestions: [],
  subagents: [],
  background: [],
})

/** `turn`: how the chat it opens with stands; `voice`: what the computer hears and says; `place`: where its shelf is, as the shell says at once. */
export async function drawnSpot(
  turn: TurnView['state'] = 'idle',
  voice: VoiceView | null = null,
  place: SpotPlace | null = PLACE,
) {
  const posted: Intent[] = []
  const store = createPageStore({
    post: (intent) => {
      posted.push(intent)
      if (intent.type === 'answer') dogs([])
    },
    saved: null,
    save: () => undefined,
  })
  /** The other chat stands with these questions. */
  const dogs = (asks: SessionView['asks']) => {
    const session = { ...chat('waiting'), id: known('s2'), title: 'Dogs', asks }
    store.receive({ type: 'ops', ops: [{ op: 'session.open', session }] })
  }
  const view: ViewState = {
    ...EMPTY_STATE,
    voice,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    open: { [known('s1')]: chat(turn) },
    sessions: [
      { id: known('s2'), title: 'Dogs', cwd: '/w/shop', harness: null, turn: 'waiting' } as never,
    ],
    listing: 'complete',
  }
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: view }] })
  const { port, tell, called } = shell()
  const stood: SpotDrawn[] = []
  const due: (() => void)[] = []
  const wait = (run: () => void) => (due.push(run), () => undefined)
  const spot: SpotPort = { ...port, stands: (drawn) => void stood.push(drawn) }
  const talk = new SpotTalk(store, spot, wait)
  const root = document.body.appendChild(document.createElement('div'))
  let unmount: (() => void) | undefined
  await act(async () => {
    unmount = mountSpot(root, { store, talk, port: spot, microphone: 'computer' })
  })
  const tells = (told: Parameters<typeof tell>[0]) => act(async () => tell(told))
  if (place !== null) await tells({ kind: 'place', place })
  return {
    stop: () => {
      unmount?.()
      talk.stop()
    },
    store,
    posted,
    talk,
    called,
    due,
    tells,
    /** The person calls it over an app, with the chat. */
    calls: (opening: number) =>
      tells({ ...opened(opening), now: { ...NOW, session: known('s1') } }),
    /** The window has the keys, as the shell was asked last. */
    keys: () => stood.at(-1)?.keys,
    /** What the shell was told last of what is drawn. */
    stood: () => stood.at(-1),
    /** The open chat has one of its own. */
    asksHere: () =>
      act(async () => {
        const session = { ...chat('waiting'), asks: LEAVE }
        store.receive({ type: 'ops', ops: [{ op: 'session.open', session }] })
      }),
    /** Another chat, in no app, has a question. */
    asks: () => act(async () => dogs(LEAVE)),
  }
}
