/**
 * The machine the catalogue's small window speaks to (`spot-frame.tsx`): it makes the window its
 * session and answers in it what the state says.
 */
import { story, VOICES } from '@localix-code/fixtures'
import { createPageStore } from '@localix-code/ui'

import { drawn } from './frame.tsx'
import { listed, otherOf, rowOf } from './spot-others.ts'
import type { SpotFrame } from './spot-states.ts'
import { computer } from './voice-computer.ts'

const none = () => undefined

/** A wide picture, as a sheet of screens is. */
const SHEET = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#24435c"/>${[0, 1, 2, 3].map((at) => `<rect x="${60 + (at % 2) * 560}" y="${60 + Math.floor(at / 2) * 410}" width="520" height="370" rx="16" fill="#f2efe8"/>`).join('')}</svg>`,
)

/** The same, as the person attached it. */
const SENT = { kind: 'image', mime: 'image/svg+xml', data: SHEET, name: 'Screenshot.png' } as const

/** The step a story's agent looked at a picture in, with that picture. */
function shot() {
  const [done] = Object.values(story('shop-done', Date.now()).state.open)
  const steps = (done?.items ?? []).flatMap((item) => ('body' in item ? [item] : []))
  const body = [{ kind: 'image', mime: 'image/svg+xml', data: SHEET }] as const
  return steps.slice(-1).map((step) => ({ ...step, body }))
}

/** What was said before in the window's chat: each question with its answer. */
const saidBefore = <U extends { id: string }, A extends { id: string }>(
  talked: readonly (readonly [string, string])[],
  user: U,
  answer: A,
) =>
  talked.flatMap(([asks, says], at) => [
    { ...user, id: `${user.id}-${at}` as U['id'], parts: [{ kind: 'text', text: asks }] as const },
    { ...answer, id: `${answer.id}-${at}` as A['id'], markdown: says, streaming: false },
  ])

/** A machine that makes the window its session and answers in it what the frame says. */
export function machineOf(frame: SpotFrame) {
  const chosen = story('markdown', Date.now())
  const [base] = Object.values(chosen.state.open)
  const user = base?.items.find((item) => 'echo' in item)
  const answerOf = base?.items.find((item) => 'markdown' in item && !('startedAt' in item))
  if (base === undefined || user === undefined || answerOf === undefined)
    throw new Error('the story has no answered question')
  const before = saidBefore(frame.talked ?? [], user, answerOf)
  const session: typeof base = {
    ...base,
    title: '',
    items: [],
    asks: [],
    plan: [],
    queue: [],
    background: [],
    subagents: [],
    suggestions: [],
    turn: { state: 'idle', since: null, stopReason: null },
  }
  const speaks = computer((message) => store.receive(message), frame.until)
  let made = 0
  let prompts = 0
  const titles = new Map<string, string>()
  /** The list has a chat from its first words, by them. */
  const lists = (id: typeof base.id, text: string, turn: 'running' | 'idle') => {
    if (!titles.has(id)) titles.set(id, text)
    const { view } = store.snapshot()
    const row = rowOf({ ...base, id, title: titles.get(id) ?? '' }, turn)
    const rows = [row, ...view.sessions.filter((each) => each.id !== id)]
    store.receive({ type: 'ops', ops: [{ op: 'sessions', rows, listing: 'complete' }] })
  }
  const other = otherOf(frame.other)
  const store = createPageStore({
    saved: null,
    save: none,
    post: (intent) => {
      speaks(intent)
      if (other !== null && 'id' in intent && intent.id === other.id)
        store.receive({ type: 'ops', ops: [{ op: 'session.open', session: other }] })
      if ('start' in intent) {
        const id = `${base.id}-${(made += 1)}` as typeof base.id
        store.receive({ type: 'ops', ops: [{ op: 'session.open', session: { ...session, id } }] })
        store.receive({ type: 'route', route: { kind: 'session', session: id } })
      }
      if (!('parts' in intent) || !('session' in intent) || intent.session === null) return
      const id = intent.session
      prompts += 1
      const answered =
        frame.answer === undefined
          ? []
          : [{ ...answerOf, markdown: frame.answer, streaming: false }]
      const asked = intent.parts.flatMap((part) => ('text' in part ? [part] : []))
      const items = [
        ...before,
        { ...user, parts: frame.sent ? [...asked, SENT] : asked },
        ...(frame.steps ? shot() : []),
        ...answered,
      ]
      const goesOn = frame.busy || (frame.leaves && prompts === 1)
      const tells = (state: 'running' | 'idle') => {
        const now = { ...session, id, items, turn: { ...session.turn, state, since: Date.now() } }
        store.receive({ type: 'ops', ops: [{ op: 'session.open', session: now }] })
        lists(id, asked.map(({ text }) => text).join(' '), state)
      }
      // An agent is seen at work before it is done.
      tells('running')
      if (!goesOn) void drawn().then(() => tells('idle'))
    },
  })
  store.receive({
    type: 'ops',
    ops: [
      {
        op: 'snapshot',
        state: { ...chosen.state, open: {}, voice: VOICES[frame.languages ?? 'ready'] },
      },
    ],
  })
  if (other !== null) store.receive({ type: 'ops', ops: [listed(other)] })
  return store
}

/** What a story's agent asks leave for: to run a command. */
export const asksToRun = () => {
  const [asking] = Object.values(story('shop-ask', Date.now()).state.open)
  return (asking?.asks ?? []).map((ask) => ('tool' in ask ? { ...ask, tool: null } : ask))
}
