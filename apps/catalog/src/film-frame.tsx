/**
 * The film's stage (`?film=shop`): the small window over other apps alive, over a stand-in for the shell and the machine, with one task of the shop
 * going on in it. The film's own pointer comes to the shelf and presses (`scripts/site-film.ts`), and the machine does what one does: it runs what it
 * is given leave for, and is done. Three sessions stand there, each of another agent. Only what the machine says by itself is called from
 * outside: `film('asks')`, `film('done')`.
 */
import { story } from '@localix-code/fixtures'
import type { SpotPort, SpotTold } from '@localix-code/ui'
import { createPageStore, mountSpot, SpotTalk } from '@localix-code/ui'

import { comes, drawn } from './frame.tsx'
import { opened } from './spot-states.ts'

type Shop = ReturnType<typeof story>['state']
type SessionView = Shop['open'][keyof Shop['open']]
type SessionRow = Shop['sessions'][number]
type Item = SessionView['items'][number]

type Beat = 'work' | 'asks' | 'run' | 'done'
declare global {
  interface Window {
    film?: (beat: 'asks' | 'done') => void
  }
}

const none = () => undefined
/** The shelf stands a little over the screen's middle, where the chat beside it has room under it. */
const MIDDLE = 0.45
/** So long a press is on its way to the agent and back. */
const SENT_MS = 160

const DONE = `Done. The cart takes **SAVE10** now.

- It takes 10% off the goods, never off delivery
- An unknown code takes nothing off

All 8 tests pass.`

/** The others at work, by their place in the shop's list: each is another agent's. */
const AGENTS = [
  [1, 'codex', 'Codex'],
  [2, 'opencode', 'OpenCode'],
] as const

const answered = (item: Item): Item => ('markdown' in item ? { ...item, markdown: DONE } : item)

function chatOf(beat: Beat): SessionView {
  const name = beat === 'asks' ? 'shop-ask' : `shop-${beat}`
  const [chat] = Object.values(story(name, Date.now()).state.open)
  if (chat === undefined) throw new Error(`${name} has no chat`)
  if (beat !== 'done') return chat
  // The look at the iPhone is the other screens' part of the story.
  const items = chat.items.filter(({ id }) => id !== ('x2' as typeof id))
  return {
    ...chat,
    items: items.map((item) => (item.id === items.at(-1)?.id ? answered(item) : item)),
  }
}

/** The list: the task, and two more that go on meanwhile. */
function rowsOf(turn: SessionRow['turn'], at: number): readonly SessionRow[] {
  const { sessions } = story('shop-work', at).state
  const [task] = sessions
  const others = AGENTS.flatMap(([index, id, name]) => {
    const row = sessions[index]
    const harness = { id: id as NonNullable<SessionRow['harness']>['id'], name }
    return row === undefined
      ? []
      : [{ ...row, harness, turn: 'running' as const, orderAt: at - index * 1000 }]
  })
  return task === undefined ? others : [{ ...task, turn, orderAt: at }, ...others]
}

/** The machine with the task, and how it goes on. */
function machine() {
  const begun = Date.now()
  const goes = (beat: Beat) => {
    const session = chatOf(beat)
    const rows = rowsOf(session.turn.state, begun)
    store.receive({
      type: 'ops',
      ops: [
        { op: 'sessions', rows, listing: 'complete' },
        { op: 'session.open', session },
      ],
    })
  }
  const store = createPageStore({
    saved: null,
    save: none,
    post: (intent) => {
      if ('answer' in intent) setTimeout(() => goes('run'), SENT_MS)
    },
  })
  const { state } = story('shop-work', begun)
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: { ...state, sessions: [] } }] })
  goes('work')
  return { store, goes }
}

export function drawFilm(root: HTMLElement): void {
  root.className = 'catalog-screen'
  root.dataset['at'] = 'right'
  document.documentElement.dataset['frame'] = ''
  const { store, goes } = machine()
  let tell: (told: SpotTold) => void = none
  let opening = 1
  let deep = 0
  const session = chatOf('work').id
  const open = (by: 'called' | 'pointed' | 'along'): SpotTold => {
    const told = opened((opening += 1), by)
    return { ...told, now: { ...told.now, session } }
  }
  const port: SpotPort = {
    hear: (heard) => {
      tell = heard
      return none
    },
    stands: (is) => {
      if (is.deep === deep) return
      deep = is.deep
      const long = innerHeight
      const place = { deep, long, middle: long * MIDDLE, dock: 0, notch: null }
      queueMicrotask(() => tell({ kind: 'place', place }))
    },
    open: (how) => queueMicrotask(() => tell(open(how))),
    leave: none,
    parts: none,
    home: none,
    voices: none,
    warn: none,
  }
  const talk = new SpotTalk(store, port)
  mountSpot(root, { store, port, talk, microphone: 'computer' })
  void (async () => {
    await drawn()
    // The person was at the task, and has gone back to their own app.
    tell(open('called'))
    await comes(() => root.querySelector<HTMLElement>('.lx-spot-open') ?? undefined)
    talk.leave()
    window.film = goes
    document.documentElement.dataset['pressed'] = ''
  })()
}
