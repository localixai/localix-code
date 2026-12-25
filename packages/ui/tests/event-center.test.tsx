/**
 * The Event Center as a person meets it: the bell with its dot while something wants them, its
 * menu with a heading per section and each event's words, a press on a row leading to what it is
 * about; an ask from ⇧⌘E opens it as the bell does; with nothing, one quiet line.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { NO_ACCOUNT, sessionId, UNTOLD } from '@localix-code/contracts'

import { createPageStore } from '../src/page/store.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { EventCenter, eventFired, useWindowEvents } from '../src/workspace/event-center.tsx'
import type { EventLead } from '../src/workspace/events.ts'
import { eventsOf } from '../src/workspace/events.ts'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, { getComputedStyle: page.getComputedStyle.bind(page) })
MotionGlobalConfig.skipAnimations = true
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const chat = sessionId('s-1')
const events = eventsOf({
  asks: [],
  sessions:
    chat === null
      ? []
      : [
          {
            id: chat,
            title: 'Fix the cart',
            cwd: '/w/shop',
            harness: null,
            turn: 'waiting',
            updatedAt: 1,
            orderAt: 0,
            createdAt: null,
          },
        ],
  terminals: [
    {
      id: 't1',
      cwd: '/w/shop',
      folder: null,
      title: null,
      program: 'npm',
      state: 'done',
      end: null,
      cols: 80,
      rows: 24,
      told: UNTOLD,
    },
  ],
  account: NO_ACCOUNT,
  phase: 'ready',
  keeper: null,
  update: null,
  outdated: null,
})

async function draw(node: React.ReactNode) {
  const box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
  await act(async () => root?.render(node))
}

const bell = () => document.querySelector<HTMLButtonElement>('.lx-window-action')

test('the bell says something waits, and its menu leads to it', async () => {
  const led: EventLead[] = []
  await draw(<EventCenter events={events} lead={(lead) => led.push(lead)} openAsk={null} />)
  expect(bell()?.hasAttribute('data-alert')).toBe(true)
  expect(bell()?.getAttribute('aria-label')).toContain('something waits for you')
  await act(async () => bell()?.click())
  const headings = [...document.querySelectorAll('.lx-list-heading')].map(
    (node) => node.textContent,
  )
  expect(headings).toEqual(['The Agent Asks You', 'Programs Finished'])
  const rows = [...document.querySelectorAll<HTMLElement>('.lx-list-entry')]
  expect(rows.map((row) => row.querySelector('.lx-list-label')?.textContent)).toEqual([
    'Fix the cart',
    'npm',
  ])
  expect(rows[1]?.querySelector('.lx-list-detail')?.textContent).toBe('Done · shop')
  await act(async () => rows[1]?.click())
  expect(led).toEqual([{ to: 'terminal', id: 't1' }])
})

test('an ask opens it; with nothing, one quiet line and no sign', async () => {
  let asked = 0
  await draw(
    <EventCenter events={[]} lead={() => undefined} openAsk={{ asked: () => (asked += 1) }} />,
  )
  expect(asked).toBe(1)
  expect(bell()?.hasAttribute('data-alert')).toBe(false)
  expect(bell()?.hasAttribute('data-working')).toBe(false)
  const rows = [...document.querySelectorAll('.lx-list-entry')]
  expect(rows.map((row) => row.textContent)).toEqual(['No new events'])
  expect(rows[0]?.getAttribute('aria-disabled')).toBe('true')
})

test('a press on a notice outside the page leads to its event, while it still waits', async () => {
  if (chat === null) throw new Error('s-1')
  const led: EventLead[] = []
  await draw(<EventCenter events={events} lead={(lead) => led.push(lead)} openAsk={null} />)
  eventFired('terminal:t1:finished')
  eventFired('terminal:gone:said')
  eventFired('chat:s-1:reply')
  expect(led).toEqual([
    { to: 'terminal', id: 't1' },
    { to: 'chat', id: chat },
  ])
  await act(async () => root?.unmount())
  root = null
  eventFired('terminal:t1:finished')
  expect(led).toHaveLength(2)
})

test('a window with no computer at all has no connection to check', async () => {
  const store = createPageStore({ post: () => undefined, saved: null, save: () => undefined })
  const connection = { ...store.snapshot().view.connection, phase: 'missing' as const }
  store.receive({ type: 'ops', ops: [{ op: 'connection', connection }] })
  const Titles = () => useWindowEvents(store).map((event) => event.title)
  // A computer there and not answering is to be looked at; none there is nothing to look at.
  await draw(<Titles />)
  expect(document.body.textContent).toBe('Check the connection to the computer')
  await act(async () =>
    root?.render(
      <SlotsProvider value={{ noDaemon: 'Add Your Computer' }}>
        <Titles />
      </SlotsProvider>,
    ),
  )
  expect(document.body.textContent).toBe('')
})
