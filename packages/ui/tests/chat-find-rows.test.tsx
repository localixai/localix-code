/**
 * Find in a long chat finds a word in a row the page does not draw yet: the chat opens with its
 * newest rows alone, and draws the rest as a query is typed. The match stays in view: the chat, at
 * its end until then, does not go back to it as the older rows make it taller.
 */
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionView } from '@localix-code/contracts'
import { sessionId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'
import { HostProvider } from '../src/host.tsx'
import { finderInUse } from '../src/lib/finders.ts'
import { createPageStore } from '../src/page/store.ts'
import { createDocsStore } from '../src/workspace/docs-store.ts'
import type { WorkspaceReaders } from '../src/workspace/index.ts'
import { Workspace } from '../src/workspace/index.ts'
import { user } from './support/items.ts'
import { openPage, typeInto } from './support/page.ts'
import { until } from './support/until.ts'

const page = openPage()
MotionGlobalConfig.skipAnimations = true
const real = {
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  matchMedia: globalThis.matchMedia,
}
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  matchMedia: page.matchMedia.bind(page),
})
afterAll(() => {
  Object.assign(globalThis, real)
  page.close()
})

// No layout here: each row drawn is ROW tall, so a chat is taller than its screen, and a row is
// brought into view by its place among them.
const ROW = 100
const tops = new WeakMap<object, number>()
const rowsOf = (node: Element) => [...node.querySelectorAll('[data-row-id]')]
Object.defineProperties(page.HTMLElement.prototype, {
  scrollHeight: {
    get(this: Element) {
      return rowsOf(this).length * ROW
    },
  },
  clientHeight: { get: () => 500 },
  scrollTop: {
    get(this: Element) {
      return tops.get(this) ?? 0
    },
    set(this: Element, top: number) {
      tops.set(this, Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight)))
    },
  },
  scrollIntoView: {
    value(this: Element) {
      const scroller = this.closest('.lx-scroller')
      const row = this.closest('[data-row-id]')
      if (scroller && row) scroller.scrollTop = rowsOf(scroller).indexOf(row) * ROW
    },
  },
})
Object.assign(page.Range.prototype, { getBoundingClientRect: () => ({ top: 900, bottom: 920 }) })

/** What watches the conversation's size, told by the test that it changed. */
const resized = new Set<() => void>()
Object.assign(globalThis, {
  ResizeObserver: class {
    constructor(private readonly told: () => void) {}
    observe(node: Element) {
      if (node.classList.contains('lx-log')) resized.add(this.told)
    }
    unobserve() {}
    disconnect() {
      resized.delete(this.told)
    }
  },
})

const nothing = () => undefined
const never = () => new Promise<never>(nothing)

/** A chat of 100 messages, one of its first the only one to say "heron". */
function longChat(): SessionView {
  const id = sessionId('s1')
  if (id === null) throw new Error('no id')
  return {
    id,
    title: 'Long',
    cwd: '/w/shop',
    harness: null,
    open: 'live',
    turn: { state: 'idle', since: null, stopReason: null },
    items: Array.from({ length: 100 }, (_, at) =>
      user(at === 5 ? 'A heron stood there.' : `Message ${at}.`),
    ),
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
}

test('a word in a row not drawn yet is found, and the row drawn and kept in view', async () => {
  const session = longChat()
  const port = new Proxy({}, { get: (_, key) => (key === 'root' ? '/w/shop' : never) })
  const readers = {
    list: never,
    changes: never,
    git: port,
    files: port,
    watch: () => nothing,
    status: never,
    diff: never,
  } as unknown as WorkspaceReaders
  const docs = createDocsStore({ getItem: () => null, setItem: nothing }, 'docs', nothing)
  const saved = { route: { kind: 'session', session: session.id }, drafts: {} } as const
  const store = createPageStore({ post: nothing, saved, save: nothing })
  store.receive({
    type: 'ops',
    ops: [{ op: 'snapshot', state: { ...EMPTY_STATE, open: { [session.id]: session } } }],
  })
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () =>
    root.render(
      <HostProvider value={store.host}>
        <Workspace store={store} readers={readers} folder="/w/shop" docs={docs} />
      </HostProvider>,
    ),
  )
  const log = () => node.querySelector('.lx-log')
  await until(() => log()?.textContent?.includes('Message 99.') === true, 'the chat')
  expect(log()?.textContent).not.toContain('heron')
  await act(async () => {
    const tab = document.createElement('button')
    node.querySelector('.lx-chat-stack')?.append(tab)
    tab.focus()
  })
  await act(async () => finderInUse()?.open())
  // As a browser tells them, in the next frame: the scroll, then the chat's new height.
  const scroller = node.querySelector<HTMLElement>('.lx-scroller')
  const frame = () =>
    act(async () => {
      scroller?.dispatchEvent(new page.Event('scroll') as unknown as Event)
      resized.forEach((told) => told())
    })
  await frame()
  // It stands at its end: 60 rows drawn, five of them on screen.
  expect(scroller?.scrollTop).toBe(55 * ROW)
  // The row alone draws nothing more: only a query is worth every row.
  expect(log()?.textContent).not.toContain('heron')
  const field = node.querySelector<HTMLInputElement>('[role="search"] input')
  if (field === null) throw new Error('no find row')
  await act(async () => typeInto(field, 'heron'))
  expect(node.querySelector('.lx-tty-find-count')?.textContent).toBe('1 of 1')
  await frame()
  expect(scroller?.scrollTop).toBe(5 * ROW)
  await act(async () => root.unmount())
})
