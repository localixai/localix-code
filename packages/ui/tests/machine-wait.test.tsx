/**
 * Why a place that reads the computer has nothing yet (TERM-150): one owner (`machine-wait.tsx`)
 * every such place reads. A skeleton stands only while an answer is on its way; a computer whose
 * remote access is off, that is offline, that needs an update or that has not let this device in
 * says so in its place, quietly, with the one thing to do, and never waits for ever.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import type { ComputerState, ConnectionView, Phase } from '@localix-code/contracts'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { MachineWait, MachineWaitProvider, waitingOf } from '../src/home/machine-wait.tsx'
import type { MachineEntry } from '../src/machines/machine-list.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const NOW = Date.parse('2026-12-17T12:00:00Z')

const connection = (phase: Phase, more: Partial<ConnectionView> = {}): ConnectionView => ({
  phase,
  daemon: null,
  problem: null,
  harnesses: [],
  denied: [],
  ...more,
})

const studio = (state?: ComputerState): MachineEntry => ({
  id: 'm1',
  name: 'Studio',
  detail: 'studio.local',
  way: 'relay',
  ...(state ? { state } : {}),
})

const said = (phase: Phase, state?: ComputerState, more: Partial<ConnectionView> = {}) =>
  waitingOf({
    connection: connection(phase, more),
    entry: studio(state),
    self: 'This browser',
    now: NOW,
  })

test('a computer that answers draws its places, and one on its way draws their skeletons', () => {
  expect(said('ready')).toEqual({ at: 'here' })
  expect(said('starting', { kind: 'ready' })).toEqual({ at: 'wait' })
  // A drop the connection mends by itself waits for its own next attempt, never a timer here.
  const passing = { title: 'Dropped', detail: '', actions: [], passing: true }
  expect(said('stopped', { kind: 'ready' }, { problem: passing })).toEqual({ at: 'wait' })
})

test('remote access off says where to turn it on', () => {
  expect(said('starting', { kind: 'remote_off' })).toEqual({
    at: 'quiet',
    title: 'Remote access is off',
    hint: 'Turn it on in Localix Code on Studio.',
    listed: true,
  })
})

test('offline says where to open it and when it was last seen', () => {
  const seen = NOW - 2 * 3_600_000
  expect(said('starting', { kind: 'offline', seen })).toEqual({
    at: 'quiet',
    title: 'Studio is offline',
    hint: 'Open Localix Code on Studio. Last seen 2 h ago.',
    listed: true,
  })
  expect(said('starting', { kind: 'offline', seen: null })).toMatchObject({
    hint: 'Open Localix Code on Studio.',
  })
})

test('an older computer needs an update, from its list or from its connection', () => {
  const update = {
    at: 'quiet',
    title: 'Studio needs an update',
    hint: 'Update Localix Code on Studio.',
    listed: true,
  } as const
  expect(said('starting', { kind: 'needs_update' })).toEqual(update)
  const tooOld = {
    title: 'localixd is older than this client needs',
    detail: '',
    actions: ['install' as const],
  }
  expect(said('failed', { kind: 'ready' }, { problem: tooOld })).toEqual(update)
})

const join = () => undefined

test('a device not let in yet keeps its request one press away, never lost', () => {
  const asking = waitingOf({
    connection: connection('starting'),
    entry: studio({ kind: 'joining' }),
    self: 'This browser',
    now: NOW,
    join,
  })
  expect(asking).toEqual({
    at: 'quiet',
    title: 'Waiting for Studio',
    hint: 'Allow this browser in Localix Code on Studio.',
    listed: true,
    act: { label: 'Show Request', run: join },
  })
  const refused = waitingOf({
    connection: connection('starting'),
    entry: studio({ kind: 'not_let_in' }),
    self: 'This browser',
    now: NOW,
    join,
  })
  expect(refused).toMatchObject({
    title: 'Studio did not let this browser in',
    act: { label: 'Ask Again' },
  })
})

test('a connection that stopped for good says its own reason, never a skeleton', () => {
  const gone = { title: 'The machine is open elsewhere', detail: '', actions: ['retry' as const] }
  expect(said('failed', { kind: 'ready' }, { problem: gone })).toEqual({
    at: 'quiet',
    title: 'The machine is open elsewhere',
    hint: '',
  })
})

async function drawn(
  phase: Phase,
  state: ComputerState | undefined,
  say?: 'all' | 'title' | 'nothing',
) {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const waiting = said(phase, state)
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <MachineWaitProvider value={waiting}>
        <MachineWait {...(say ? { say } : {})}>
          <span className="lx-skeleton" />
        </MachineWait>
      </MachineWaitProvider>,
    )
  })
  return root
}

test('a place draws its skeleton while it waits, and the words once it would wait for nothing', async () => {
  expect((await drawn('starting', { kind: 'ready' })).querySelector('.lx-skeleton')).not.toBeNull()
  const off = await drawn('starting', { kind: 'remote_off' })
  expect(off.querySelector('.lx-skeleton')).toBeNull()
  expect(off.querySelector('[role="status"]')?.textContent).toBe(
    'Remote access is offTurn it on in Localix Code on Studio.',
  )
  const line = await drawn('starting', { kind: 'remote_off' }, 'title')
  expect(line.textContent).toBe('Remote access is off')
  const nothing = await drawn('starting', { kind: 'remote_off' }, 'nothing')
  expect(nothing.textContent).toBe('')
})

/** The window's computer as a browser on that very computer reaches it, by its port. */
const here = (state: ComputerState) =>
  waitingOf({
    connection: connection('starting'),
    entry: { ...studio(state), way: 'local' },
    self: 'This browser',
    now: NOW,
  })

test('a browser on that very computer opens Localix Code there; another device has the words alone', () => {
  const open = { label: 'Open Localix Code', href: 'ai.localix.code://settings/remote' }
  expect(here({ kind: 'remote_off' })).toMatchObject({ link: open })
  expect(here({ kind: 'offline', seen: null })).toMatchObject({ link: open })
  expect(here({ kind: 'needs_update' })).not.toHaveProperty('link')
  expect(said('starting', { kind: 'remote_off' })).not.toHaveProperty('link')
})

test('the link is drawn as a button that opens the app', () => {
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const value = {
    at: 'quiet',
    title: 'Remote access is off',
    hint: 'Turn it on in Localix Code on Studio.',
    link: { label: 'Open Localix Code', href: 'ai.localix.code://settings/remote' },
  } as const
  act(() =>
    root.render(
      <MachineWaitProvider value={value}>
        <MachineWait>
          <span>skeleton</span>
        </MachineWait>
      </MachineWaitProvider>,
    ),
  )
  const link = element.querySelector('a')
  expect(link?.getAttribute('href')).toBe('ai.localix.code://settings/remote')
  expect(link?.textContent).toBe('Open Localix Code')
  act(() => root.unmount())
  element.remove()
})

test('a computer that cannot answer while another is ready offers that one by name', () => {
  const picked: string[] = []
  const mac: MachineEntry = {
    id: 'mac',
    name: 'okak’s MacBook Pro',
    detail: '',
    way: 'relay',
    state: { kind: 'ready' },
  }
  const vm = studio({ kind: 'offline', seen: NOW - 21 * 60_000 })
  const offered = waitingOf({
    connection: connection('starting'),
    entry: vm,
    self: 'This browser',
    now: NOW,
    others: { list: [vm, mac], pick: (id) => picked.push(id) },
  })
  expect(offered).toMatchObject({
    title: 'Studio is offline',
    act: { label: 'Use okak’s MacBook Pro' },
  })
  if (offered.at === 'quiet') offered.act?.run()
  expect(picked).toEqual(['mac'])
  // None ready: nothing is offered; a request to be let in keeps its own press.
  const alone = waitingOf({
    connection: connection('starting'),
    entry: vm,
    self: 'This browser',
    now: NOW,
    others: { list: [vm, { ...mac, state: { kind: 'remote_off' } }], pick: () => undefined },
  })
  expect(alone).not.toHaveProperty('act')
  const asking = waitingOf({
    connection: connection('starting'),
    entry: studio({ kind: 'joining' }),
    self: 'This browser',
    now: NOW,
    join,
    others: { list: [mac], pick: () => undefined },
  })
  expect(asking).toMatchObject({ act: { label: 'Show Request' } })
})
