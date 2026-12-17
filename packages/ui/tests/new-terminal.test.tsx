/**
 * New Terminal opens the shell it asked for, however late localixd's answer reaches the page. On a
 * phone over the relay the answer comes a tick or more after the press, and the main pane may
 * still show the terminal opened before (or nothing): the request waits for its own shell, opens
 * it as a file opens, and never opens another one or nothing in its place.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, ShownTerminal, ViewOp } from '@localix-code/contracts'
import { blankScreen, MAIN_PANE } from '@localix-code/contracts'

import { createPageStore } from '../src/page/store.ts'
import type { Doc, WorkDocs } from '../src/workspace/docs.ts'
import { NO_DOCS } from '../src/workspace/docs.ts'
import type { Front, Terminals, Work } from '../src/workspace/front.ts'
import { useTerminals } from '../src/workspace/front.ts'
import { openPage } from './support/page.ts'

const page = openPage()
// The page store tells the page once a frame; here a frame is the next turn of the loop.
const frame = globalThis.requestAnimationFrame
globalThis.requestAnimationFrame = (run: FrameRequestCallback) =>
  setTimeout(() => run(0), 0) as unknown as number
afterAll(() => {
  globalThis.requestAnimationFrame = frame
  page.close()
})

const shownAs = (state: ShownTerminal['state']): ShownTerminal => ({
  state,
  screen: blankScreen(80, 24),
  title: null,
  back: 0,
  history: 0,
  secret: false,
  mouse: false,
})

/** The pane a `term.new` names, as the core reads it. */
const paneOfAsk = (intent: Intent): string =>
  (intent.type === 'term.new' ? intent.pane : undefined) ?? MAIN_PANE

const shownOp = (pane: string, state: ShownTerminal['state'] | null): ViewOp => ({
  op: 'terminal.shown',
  pane,
  shown: state === null ? null : shownAs(state),
})

/** A workspace's terminals over a page store whose host answers only when the test says. */
function mount() {
  const posted: Intent[] = []
  const store = createPageStore({ post: (i) => posted.push(i), saved: null, save: () => {} })
  const opened: Doc[] = []
  const bySession = new Map<string, WorkDocs>()
  let currentSession = 's1'
  const makeWork = (): Work =>
    ({
      session: currentSession,
      keepTerminals: () => {},
      open: (doc: Doc) => opened.push(doc),
      change: () => {},
      changeIn: (session: string, how: (now: WorkDocs) => WorkDocs) => {
        const now = bySession.get(session) ?? NO_DOCS
        bySession.set(session, how(now))
      },
      docs: { docs: [], front: null },
    }) as unknown as Work
  // A new shell opens as any document does: through the front.
  const front = {
    toDoc: () => {},
    show: () => {},
    open: (doc: Doc) => opened.push(doc),
  } as unknown as Front
  const seen: { terms: Terminals | null } = { terms: null }
  function Probe(props: { readonly session?: string }) {
    currentSession = props.session ?? 's1'
    seen.terms = useTerminals(store, makeWork(), '/home/me/shop', front)
    return null
  }
  const root = createRoot(
    page.document.body.appendChild(page.document.createElement('div')) as never,
  )
  const tell = async (ops: readonly ViewOp[]) => {
    await act(async () => {
      store.receive({ type: 'ops', ops })
      await new Promise((done) => setTimeout(done, 5))
    })
  }
  const ready = {
    op: 'connection',
    connection: { phase: 'ready', daemon: null, problem: null, harnesses: [], denied: [] },
  } as unknown as ViewOp
  const asked = () => posted.filter((each) => each.type === 'term.new')
  return {
    Probe,
    root,
    seen,
    posted,
    opened,
    bySession,
    tell,
    ready,
    asked,
    paneOf: paneOfAsk,
    shown: shownOp,
  }
}

test('a shell whose opening reaches the page a tick late is still opened', async () => {
  const t = mount()
  await act(async () => t.root.render(<t.Probe />))
  await t.tell([t.ready])
  await act(async () => t.seen.terms?.add())
  // The press is rendered before localixd's answer comes back.
  await act(async () => new Promise((done) => setTimeout(done, 5)))
  const [intent] = t.asked()
  if (intent === undefined) throw new Error('no shell asked for')
  const pane = t.paneOf(intent)
  await t.tell([t.shown(pane, { at: 'opening' })])
  await t.tell([t.shown(pane, { at: 'running', id: 't-new' })])
  expect(t.opened).toEqual([{ kind: 'terminal', id: 't-new' }])
  await act(async () => t.root.unmount())
})

test('the terminal shown before is never opened in place of the new one', async () => {
  const t = mount()
  await act(async () => t.root.render(<t.Probe />))
  await t.tell([t.ready, t.shown(MAIN_PANE, { at: 'running', id: 't-old' })])
  await act(async () => t.seen.terms?.add())
  await act(async () => new Promise((done) => setTimeout(done, 5)))
  const [intent] = t.asked()
  if (intent === undefined) throw new Error('no shell asked for')
  await t.tell([t.shown(t.paneOf(intent), { at: 'running', id: 't-new' })])
  expect(t.opened).toEqual([{ kind: 'terminal', id: 't-new' }])
  await act(async () => t.root.unmount())
})

test('a second press while the first shell opens is not dropped, and each opens its own', async () => {
  const t = mount()
  await act(async () => t.root.render(<t.Probe />))
  await t.tell([t.ready])
  await act(async () => t.seen.terms?.add())
  await act(async () => t.seen.terms?.add())
  const [first, second] = t.asked()
  if (first === undefined || second === undefined) throw new Error('a press was dropped')
  expect(t.paneOf(first)).not.toBe(t.paneOf(second))
  await t.tell([t.shown(t.paneOf(second), { at: 'running', id: 't-2' })])
  await t.tell([t.shown(t.paneOf(first), { at: 'running', id: 't-1' })])
  expect(t.opened).toEqual([
    { kind: 'terminal', id: 't-2' },
    { kind: 'terminal', id: 't-1' },
  ])
  await act(async () => t.root.unmount())
})

test('the pane a shell was asked in lets it go once the document shows it, not before', async () => {
  const t = mount()
  await act(async () => t.root.render(<t.Probe />))
  await t.tell([t.ready])
  await act(async () => t.seen.terms?.add())
  const [intent] = t.asked()
  if (intent === undefined) throw new Error('no shell asked for')
  const pane = t.paneOf(intent)
  const hidden = () =>
    t.posted.filter((each) => each.type === 'term.hide' && 'pane' in each && each.pane === pane)
  await t.tell([t.shown(pane, { at: 'running', id: 't-new' })])
  expect(hidden()).toEqual([])
  // The sheet (or the centre) shows the new terminal in its own pane.
  await t.tell([t.shown('phone-sheet', { at: 'running', id: 't-new' })])
  expect(hidden()).toHaveLength(1)
  await act(async () => t.root.unmount())
})

test('a shell that fails to start is said, its pane let go, and nothing is opened', async () => {
  const t = mount()
  await act(async () => t.root.render(<t.Probe />))
  await t.tell([t.ready])
  await act(async () => t.seen.terms?.add())
  const [intent] = t.asked()
  if (intent === undefined) throw new Error('no shell asked for')
  const pane = t.paneOf(intent)
  await t.tell([t.shown(pane, { at: 'failed', why: 'no shell here' })])
  expect(t.opened).toEqual([])
  const hid = t.posted.some(
    (each) => each.type === 'term.hide' && 'pane' in each && each.pane === pane,
  )
  expect(hid).toBe(true)
  expect(t.seen.terms?.adding).toBe(false)
  await act(async () => t.root.unmount())
})

test('switching sessions before a requested terminal starts keeps it in the originating session', async () => {
  const t = mount()
  await act(async () => t.root.render(<t.Probe session="session-a" />))
  await t.tell([t.ready])
  await act(async () => t.seen.terms?.add())
  const [intent] = t.asked()
  if (intent === undefined) throw new Error('no shell asked for')
  const pane = t.paneOf(intent)
  // User switches to Session B before localixd answers for Session A's terminal.
  await act(async () => t.root.render(<t.Probe session="session-b" />))
  await t.tell([t.shown(pane, { at: 'running', id: 't-from-a' })])
  // Session B never gets Session A's terminal; Session A receives it cleanly and pane is released.
  expect(t.opened).toEqual([])
  expect(t.bySession.get('session-a')?.docs).toEqual([{ kind: 'terminal', id: 't-from-a' }])
  expect(t.bySession.has('session-b')).toBe(false)
  const hid = t.posted.some(
    (each) => each.type === 'term.hide' && 'pane' in each && each.pane === pane,
  )
  expect(hid).toBe(true)
  await act(async () => t.root.unmount())
})
