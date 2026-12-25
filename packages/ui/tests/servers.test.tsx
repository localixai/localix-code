/**
 * The screens of a phone's server: its repair says why it stopped and leads back by
 * itself; its own screen offers the one act that fits where it stands; and its words for a hand to feel.
 */
import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import { afterAll, afterEach, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { ServerActs } from '../src/servers/server-acts.tsx'
import { ServerHome } from '../src/servers/server-home.tsx'
import { ServerRepair } from '../src/servers/server-repair.tsx'
import { ServerSheet } from '../src/servers/server-sheet.tsx'
import { cueOf, statusOf } from '../src/servers/server-words.ts'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

async function draw(what: ReactNode): Promise<HTMLElement> {
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => {
    root = createRoot(node)
    root.render(what)
  })
  return node
}

const button = (at: HTMLElement, words: string): HTMLButtonElement | undefined =>
  [...at.querySelectorAll('button')].find((each) => each.textContent?.includes(words))

const press = (at: HTMLElement, words: string) => act(async () => button(at, words)?.click())

const RUNNING: PhoneServer = {
  id: 'a',
  name: 'This phone',
  phase: 'running',
  why: null,
  job: null,
  installed: true,
  versions: { ubuntu: '24.04.5', node: '26.15.1', localixd: '0.19.0' },
}

function phone(over: Partial<PhoneServers> = {}) {
  const did: string[] = []
  const servers: PhoneServers = {
    subscribe: () => () => undefined,
    snapshot: () => [RUNNING],
    create: async () => {
      did.push('create')
      return RUNNING
    },
    start: async (id) => void did.push(`start ${id}`),
    stop: async (id) => void did.push(`stop ${id}`),
    repair: async () => undefined,
    remote: async () => undefined,
    rename: async () => undefined,
    remove: async () => 0,
    size: async () => 0,
    ...over,
  }
  return { servers, did }
}

test('a repair is watched, says why it stopped, and leads back by itself once the server runs', async () => {
  const { servers, did } = phone()
  const opened: string[] = []
  const screen = (server: PhoneServer) => (
    <ServerRepair servers={servers} server={server} open={() => opened.push('open')} />
  )
  const at = await draw(screen({ ...RUNNING, phase: 'failed', why: 'No space left on device' }))
  expect(at.textContent).toContain('No space left on device')
  await press(at, 'Try Again')
  expect(did).toEqual(['start a'])
  await act(async () => root?.render(screen({ ...RUNNING, phase: 'installing' })))
  expect(opened).toEqual([])
  await act(async () => root?.render(screen(RUNNING)))
  expect(opened).toEqual(['open'])
})

const nothing = () => undefined
const home = (servers: PhoneServers, server: PhoneServer) => (
  <ServerHome servers={servers} server={server} others={[]} pick={nothing} manage={nothing} />
)

test('a stopped server says why and starts at one press, and one on its way waits', async () => {
  const { servers, did } = phone()
  const at = await draw(home(servers, { ...RUNNING, phase: 'failed', why: 'out of memory' }))
  expect(at.querySelector('[role="alert"]')?.textContent).toBe('out of memory')
  await press(at, 'Start')
  expect(did).toEqual(['start a'])
  await act(async () => root?.unmount())
  const going = await draw(home(servers, { ...RUNNING, phase: 'stopping' }))
  expect(button(going, 'Stopping')?.disabled).toBe(true)
})

test('what is done to a server is one set of rows, Stop among them only while it runs', async () => {
  const { servers, did } = phone()
  const rows = (server: PhoneServer) => (
    <ServerActs servers={servers} server={server} repairing={nothing} />
  )
  const at = await draw(rows(RUNNING))
  expect(button(at, 'New Server')).toBeUndefined()
  await press(at, 'Stop')
  expect(did).toEqual(['stop a'])
  await act(async () => root?.unmount())
  const stopped = await draw(rows({ ...RUNNING, phase: 'stopped' }))
  expect(button(stopped, 'Stop')).toBeUndefined()
  expect(button(stopped, 'Repair')).toBeDefined()
})

test('a repair is watched only once the phone took it, never while the server still runs', async () => {
  const took: { now?: () => void } = {}
  const { servers } = phone({ repair: () => new Promise((done) => (took.now = done)) })
  const watched: string[] = []
  await draw(
    <ServerSheet
      servers={servers}
      server={RUNNING}
      open
      close={nothing}
      repairing={() => watched.push('watched')}
      another={nothing}
    />,
  )
  await press(document.body, 'Repair')
  expect(watched).toEqual([])
  await act(async () => took.now?.())
  expect(watched).toEqual(['watched'])
})

test('its state in words, and what the hand feels as it moves', () => {
  expect(statusOf(RUNNING)).toBe('Running')
  expect(statusOf({ ...RUNNING, phase: 'installing' })).toBe('Starting…')
  expect(cueOf('starting', 'running')).toBe('done')
  expect(cueOf('installing', 'failed')).toBe('stopped')
  expect(cueOf(undefined, 'running')).toBeNull()
  expect(cueOf('running', 'stopping')).toBeNull()
})
