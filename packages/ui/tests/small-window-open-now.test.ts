/**
 * What the shell is told is open: the open chat's own folder, its agent, model and thought level, or
 * the draft's, or the model chosen in Settings, once it has stood a second and only as it changes;
 * nulls for a project of another computer; nothing while the person has the window over other apps off.
 */
import { afterEach, expect, test } from 'bun:test'

import type { OptionView, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { setPreference } from '../src/lib/preferences.ts'
import { createPageStore } from '../src/page/store.ts'
import type { PageStore } from '../src/page/store.ts'
import { followOpenNow } from '../src/small-window/open-now.ts'
import { setSmallWindow } from '../src/small-window/switch.ts'
import type { SmallWindowNow } from '../src/small-window/port.ts'
import { fakeSmallWindow } from './support/small-window.ts'

const S1 = sessionId('s1')
if (S1 === null) throw new Error('fixture id rejected')

const CART = '/w/shop/.worktrees/cart'
const select = (id: string, category: string | null, value: string): OptionView => ({
  kind: 'select',
  id,
  name: id,
  category,
  value,
  choices: { groups: [] },
})

const viewOf = (open: 'opening' | 'live', model = 'codex/large'): ViewState =>
  ({
    ...EMPTY_STATE,
    workspace: { ...EMPTY_STATE.workspace, folders: [{ path: '/w/shop', name: 'shop' }] },
    sessions: [{ id: 's1', cwd: CART, harness: { id: 'codex', name: 'Codex' } }],
    open: {
      s1: {
        id: 's1',
        cwd: open === 'live' ? CART : '',
        harness: { id: 'codex', name: 'Codex' },
        open,
        options:
          open === 'live'
            ? [select('model', 'model', model), select('effort', 'thought_level', 'high')]
            : [],
      },
    },
  }) as unknown as ViewState

/** A page whose state is set by hand, and the one timer it arms, run by hand. */
function page(first: ViewState) {
  const real = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  let snap = { ...real.snapshot(), view: first }
  const listeners = new Set<() => void>()
  const store: PageStore = {
    ...real,
    snapshot: () => snap,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
  let due: (() => void) | null = null
  let armed = 0
  return {
    store,
    show: (next: Partial<typeof snap>) => {
      snap = { ...snap, ...next }
      for (const listener of listeners) listener()
    },
    later: (run: () => void) => {
      due = run
      armed += 1
      return () => {
        due = null
      }
    },
    pass: () => {
      const run = due
      due = null
      run?.()
    },
    armed: () => armed,
    listeners,
  }
}

const turns = async () => {
  for (let at = 0; at < 4; at += 1) await Promise.resolve()
}
let gone = () => {}
afterEach(() => {
  gone()
  gone = () => {}
  setPreference('smallWindow', false)
})

const CHAT = { route: { kind: 'session', session: S1 } } as const
const HOME = { route: { kind: 'home' } } as const

const STARTS = [
  { option: 'model', value: 'codex/large' },
  { option: 'effort', value: 'high' },
]
const SHOP = { session: null, project: '/w/shop', harness: null, options: [] }
const LIVE = {
  session: String(S1),
  project: '/w/shop/.worktrees/cart',
  harness: 'codex',
  options: STARTS,
}

test('the open chat’s own folder, agent, model and thought level, once they stand', async () => {
  setPreference('smallWindow', true)
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  const at = page(viewOf('opening'))
  const told: SmallWindowNow[] = []
  const stop = followOpenNow(at.store, true, (now) => told.push(now), { later: at.later })
  at.pass()
  expect(told).toEqual([SHOP])
  // A chat still opening is known by its row: the project before it is not meant any more.
  at.show(CHAT)
  at.pass()
  expect(told.at(-1)).toEqual({ ...LIVE, options: [] })
  at.show({ view: viewOf('live') })
  // Words streamed into the chat neither tell again nor put off what waits.
  const armed = at.armed()
  at.show({ view: { ...viewOf('live') } })
  expect(at.armed()).toBe(armed)
  at.pass()
  expect(told.at(-1)).toEqual(LIVE)
  // Gone through on the way to another, a chat is not told.
  at.show(HOME)
  at.show(CHAT)
  at.pass()
  expect(told).toHaveLength(3)
  stop()
  expect(at.listeners.size).toBe(0)
})

test('a new chat is told by its draft', async () => {
  setPreference('smallWindow', true)
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  const view = viewOf('live')
  const draft = { ...view.draft, harness: 'codex', options: view.open[S1]?.options ?? [] }
  const at = page({ ...view, draft } as ViewState)
  const told: SmallWindowNow[] = []
  const stop = followOpenNow(at.store, true, (now) => told.push(now), { later: at.later })
  at.pass()
  expect(told).toEqual([{ session: null, project: '/w/shop', harness: 'codex', options: STARTS }])
  stop()
})

test('told again as the window comes in front', async () => {
  setPreference('smallWindow', true)
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  const at = page(viewOf('live'))
  const told: SmallWindowNow[] = []
  const front = new EventTarget()
  const stop = followOpenNow(at.store, true, (now) => told.push(now), { later: at.later, front })
  at.pass()
  front.dispatchEvent(new Event('focus'))
  at.pass()
  expect(told).toHaveLength(2)
  stop()
})

test('told at once as the window is left, for the app the person goes to', async () => {
  setPreference('smallWindow', true)
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  const at = page(viewOf('live'))
  const told: SmallWindowNow[] = []
  const front = new EventTarget()
  const stop = followOpenNow(at.store, true, (now) => told.push(now), { later: at.later, front })
  at.show(CHAT)
  expect(told).toEqual([])
  front.dispatchEvent(new Event('blur'))
  expect(told).toEqual([LIVE])
  // Its second over, it is not told twice.
  at.pass()
  expect(told).toHaveLength(1)
  stop()
})

test('a project of another computer is none here', async () => {
  setPreference('smallWindow', true)
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  const at = page(viewOf('live'))
  at.show(CHAT)
  const told: SmallWindowNow[] = []
  const stop = followOpenNow(at.store, false, (now) => told.push(now), { later: at.later })
  at.pass()
  expect(told).toEqual([{ session: null, project: null, harness: null, options: [] }])
  stop()
})

test('nothing is told while it is off, and all of it as it goes on', async () => {
  gone = setSmallWindow(fakeSmallWindow().port)
  await turns()
  const at = page(viewOf('live'))
  const told: SmallWindowNow[] = []
  const stop = followOpenNow(at.store, true, (now) => told.push(now), { later: at.later })
  at.pass()
  expect(at.armed()).toBe(0)
  setPreference('smallWindow', true)
  at.pass()
  expect(told).toHaveLength(1)
  // Turned off before its second was over, it is not told.
  at.show(CHAT)
  setPreference('smallWindow', false)
  at.pass()
  expect(told).toHaveLength(1)
  stop()
})
