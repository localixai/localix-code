/**
 * The keys of the window over other apps as its page asks the shell for them (`spot/spot-window.tsx`): a line that says why it could
 * not open folds by the keys every window folds by, and a question from another chat has them once the person has called the
 * window to it, whatever stands under it: that line, a call's card or an agent at work. Nobody else is given them.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { SessionView, TurnView, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { act } from 'react'

import { createPageStore } from '../src/page/store.ts'
import { askHands, dropHandsAsk } from '../src/spot/hands-ask.ts'
import type { SpotPort } from '../src/spot/spot-port.ts'
import { mountSpot } from '../src/spot/spot-page.tsx'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { beginCall, callNow, endCall, shrinkCall } from '../src/voice/call.ts'
import { openPage } from './support/page.ts'
import { LOOK, NOW, opened, shell } from './support/spot.ts'

const page = openPage()
const query = globalThis.matchMedia
globalThis.matchMedia = page.matchMedia.bind(page) as unknown as typeof matchMedia
page.Element.prototype.getBoundingClientRect = () => ({ width: 300, height: 60 }) as never

const known = (of: string) => {
  const id = sessionId(of)
  if (id === null) throw new Error('fixture id rejected')
  return id
}

let stop = () => {}
afterEach(async () => {
  await act(async () => {
    stop()
    dropHandsAsk(known('s2'))
    endCall()
  })
  document.body.innerHTML = ''
})
afterAll(async () => {
  globalThis.matchMedia = query
  await page.happyDOM.close()
})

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

/** The window as the page draws it, over a shell that writes down what it is told; `turn`: how the chat it opens with stands. */
async function drawn(turn: TurnView['state'] = 'idle') {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const view: ViewState = {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    open: { [known('s1')]: chat(turn) },
    sessions: [
      { id: known('s2'), title: 'Dogs', cwd: '/w/shop', harness: null, turn: 'waiting' } as never,
    ],
    listing: 'complete',
  }
  store.receive({ type: 'ops', ops: [{ op: 'snapshot', state: view }] })
  const { port, tell, called } = shell()
  const sizes: Parameters<SpotPort['size']>[0][] = []
  const due: (() => void)[] = []
  const wait = (run: () => void) => (due.push(run), () => undefined)
  const spot: SpotPort = { ...port, size: (size) => void sizes.push(size) }
  const talk = new SpotTalk(store, spot, () => ['en'], wait)
  const root = document.body.appendChild(document.createElement('div'))
  let unmount: (() => void) | undefined
  await act(async () => {
    unmount = mountSpot(root, { store, talk, port: spot })
  })
  stop = () => {
    unmount?.()
    talk.stop()
  }
  const tells = (told: Parameters<typeof tell>[0]) => act(async () => tell(told))
  return {
    talk,
    called,
    due,
    tells,
    /** The person calls it over an app, with the chat. */
    calls: (desk: number) =>
      tells({ ...opened(LOOK, desk), now: { ...NOW, session: known('s1') } }),
    /** The window has the keys, as the shell was asked last. */
    keys: () => sizes.at(-1)?.keys,
    /** Another chat, in no app, has a question. */
    asks: () => act(async () => void askHands('s2', 'Press “Send” in Mail?', 'Press')),
  }
}

const question = () => document.querySelector<HTMLElement>('.lx-hands-asked')
const key = (name: string) =>
  act(async () => {
    const event = new page.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
    ;(document.activeElement ?? document.body).dispatchEvent(event as unknown as Event)
  })
/** The system gives this window the keys, and its web view puts them on the first button. */
const comes = () =>
  act(async () => {
    document.querySelector('button')?.focus()
    window.dispatchEvent(new page.Event('focus') as unknown as Event)
  })

test('a line that says why it could not open has the keys, and Escape folds it', async () => {
  for (const why of ['reads', 'closed', 'silent'] as const) {
    const { talk, tells, keys } = await drawn()
    await tells({ kind: 'refused', why })
    expect([why, keys()]).toEqual([why, true])
    await comes()
    await key('Escape')
    expect([why, talk.state().stage]).toEqual([why, 'gone'])
    await act(async () => stop())
  }
})

test('the shortcut folds that line at once on a call too, which goes along with the person', async () => {
  const { talk, tells, called, due } = await drawn()
  await act(async () => beginCall(known('s1')))
  await tells({ kind: 'refused', why: 'closed' })
  await tells({ kind: 'closed' })
  expect([talk.state().stage, callNow()?.held]).toEqual(['gone', true])
  for (const each of due.splice(0)) each()
  expect(called).toContain('open null unasked')
})

test('a command of the app is looked for in the menu of the window, unfolded from a call’s card', async () => {
  const { talk, calls } = await drawn()
  await calls(1)
  await act(async () => {
    beginCall(known('s1'))
    shrinkCall(true)
  })
  expect(document.querySelector('.lx-menu-panel')).toBeNull()
  await act(async () => talk.press('command'))
  expect(document.querySelector('.lx-menu-panel')?.getAttribute('aria-label')).toBe(
    'More to Do Here',
  )
  expect([talk.state().finds, callNow()?.small]).toEqual([null, false])
})

test('a question stands on over that line, and is answered there', async () => {
  const { tells, asks, keys } = await drawn()
  await asks()
  expect([question() !== null, keys()]).toEqual([true, false])
  await tells({ kind: 'refused', why: 'closed' })
  expect(document.querySelector('.lx-spot-refused')).not.toBeNull()
  expect(keys()).toBe(true)
  await comes()
  expect(document.activeElement === question()).toBe(true)
  await key('Escape')
  // No to the question, and not to the line.
  expect([question(), document.querySelector('.lx-spot-refused') !== null]).toEqual([null, true])
})

test('called to a question, a call’s card has the keys for as long as that stands', async () => {
  const { calls, asks, keys } = await drawn()
  await calls(1)
  await act(async () => {
    beginCall(known('s1'))
    shrinkCall(true)
  })
  expect(keys()).toBe(false)
  // It comes while they type in their app.
  await asks()
  expect([question() !== null, keys()]).toEqual([true, false])
  await calls(2)
  expect(keys()).toBe(true)
  await comes()
  expect(document.activeElement === question()).toBe(true)
  await key('Escape')
  expect([question(), keys()]).toEqual([null, false])
})

test('called to a question over an agent at work, the question has the keys', async () => {
  const { calls, asks } = await drawn('running')
  await asks()
  await calls(1)
  await comes()
  expect(document.activeElement === question()).toBe(true)
})
