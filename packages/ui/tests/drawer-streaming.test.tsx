/**
 * A phone's drawer stays still while a chat streams (TERM-152). A word the agent writes changes
 * only that chat's transcript, so nothing of the drawer draws again for it, shut or open: not the
 * drawer, not its lists of chats and terminals, and not the workspace's side and terminals that
 * hold it. What the drawer shows (a new chat in the list) still reaches it at once.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ProfilerOnRenderCallback } from 'react'
import { act, Profiler } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { SessionRow, SessionView, ViewOp, ViewState } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { STILL } from '../src/files/project-moves.ts'
import { HostProvider } from '../src/host.tsx'
import { createPageStore } from '../src/page/store.ts'
import type { PageStore } from '../src/page/store.ts'
import { useChatBringsProject } from '../src/workspace/chat-project.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import type { Front, Work } from '../src/workspace/front.ts'
import { useTerminals } from '../src/workspace/front.ts'
import { PhoneDrawer } from '../src/workspace/phone-drawer.tsx'
import type { WorkspaceReaders } from '../src/workspace/readers.ts'
import { id, text } from './support/items.ts'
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
const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})

function sid(raw: string) {
  const made = sessionId(raw)
  if (made === null) throw new Error(`no id ${raw}`)
  return made
}

const S1 = sid('s1')

const row = (raw: string, updatedAt: number): SessionRow => ({
  id: sid(raw),
  title: `Chat ${raw}`,
  cwd: '/w/shop',
  harness: null,
  turn: 'running',
  updatedAt,
  orderAt: 0,
  createdAt: null,
})

const live: SessionView = {
  id: S1,
  title: 'Chat s1',
  cwd: '/w/shop',
  harness: null,
  open: 'live',
  turn: { state: 'running', since: 1, stopReason: null },
  items: [text('a1', 'Reading the tests.'), text('tail', 'Looking', true)],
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
}

const state: ViewState = { ...EMPTY_STATE, sessions: [row('s1', 2)], open: { [S1]: live } }

/** A host the drawer only reads: every port answers nothing. */
const idle = (): unknown =>
  new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })

/** The side's hooks of the workspace that holds the drawer, and the drawer itself. */
const docs = createDocsStore({ getItem: () => null, setItem: () => undefined }, 'docs', () => {})
const work = { session: 's1', keepTerminals: () => {}, docs: { docs: [], front: null } }

function Side(props: { readonly store: PageStore; readonly open: boolean }) {
  const { store } = props
  useChatBringsProject(store, '', undefined)
  useTerminals(store, work as unknown as Work, '', idle() as Front)
  return (
    <PhoneDrawer
      store={store}
      readers={idle() as WorkspaceReaders}
      folder=""
      view="sessions"
      setView={() => {}}
      openFile={() => {}}
      openDiff={() => {}}
      chosen={null}
      changed={STILL}
      account={false}
      renamed={() => {}}
      newSession={() => {}}
      docs={docs}
      open={props.open}
      set={() => {}}
      places={null}
      terminals={{ open: () => {}, add: () => {} }}
      openPage={() => {}}
      devices={{ front: null, open: () => undefined, beside: null }}
      tabs={{ count: 0, shown: false, set: () => {}, show: () => {}, chat: () => {} }}
      settings={() => {}}
    />
  )
}

async function drawn(open: boolean) {
  const store = createPageStore({
    post: () => {},
    saved: { route: { kind: 'session', session: S1 }, drafts: {} },
    save: () => {},
  })
  const tell = async (...ops: readonly ViewOp[]) => {
    await act(async () => {
      store.receive({ type: 'ops', ops })
      await new Promise((done) => setTimeout(done, 0))
    })
  }
  await tell({ op: 'snapshot', state })
  const drawsBy = { count: 0 }
  const counted: ProfilerOnRenderCallback = () => {
    drawsBy.count += 1
  }
  const node = document.body.appendChild(document.createElement('div'))
  const root = createRoot(node)
  roots.push(root)
  await act(async () =>
    root.render(
      <HostProvider value={store.host}>
        <Profiler id="side" onRender={counted}>
          <Side store={store} open={open} />
        </Profiler>
      </HostProvider>,
    ),
  )
  // Whatever the first frames settle (a measured edge, a list read) is done before counting.
  await tell()
  drawsBy.count = 0
  return { node, tell, drawsBy }
}

const word: ViewOp = {
  op: 'item.append',
  session: S1,
  id: id('tail'),
  text: ' more',
  terminal: null,
}

for (const open of [false, true]) {
  test(`a streamed word draws nothing of the drawer ${open ? 'open' : 'shut'}`, async () => {
    const at = await drawn(open)
    for (let n = 0; n < 5; n += 1) await at.tell(word)
    expect(at.drawsBy.count).toBe(0)
    // A chat the machine lists now is in the drawer's list at once.
    await at.tell({ op: 'row', row: row('s2', 3) })
    expect(at.drawsBy.count).toBeGreaterThan(0)
    expect(at.node.textContent).toContain('Chat s2')
  })
}
