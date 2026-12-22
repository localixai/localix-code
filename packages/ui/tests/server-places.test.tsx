/**
 * The places of a phone's server that follow it by its id: the agents it can still be given, in the
 * agents panel, and the cover over a chat whose server is stopped.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { PhoneServer, PhoneServers } from '@localix-code/contracts'
import { PHONE_AGENTS } from '@localix-code/contracts'

import { PhoneAgentsOffer } from '../src/servers/agents-offer.tsx'
import { StoppedCover } from '../src/servers/server-stopped.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const make = (over: Partial<PhoneServer>) =>
  ({ servers: [{ id: 's1', name: 'Phone', agents: [], job: null, why: null, ...over }] }) as never

/** The phone's servers as the shell tells them: `tell` changes the one there is. */
function shell(first: Partial<PhoneServer>) {
  let now = make(first)
  const heard = new Set<() => void>()
  const started: string[] = []
  const servers = {
    snapshot: () => now,
    subscribe: (listener: () => void) => {
      heard.add(listener)
      return () => heard.delete(listener)
    },
    start: async (id: string) => void started.push(id),
    catalog: async () => ({
      base: 0,
      ready: true,
      agents: PHONE_AGENTS.map((id) => ({ id, label: `The ${id}`, megabytes: 1 })),
      keys: [],
    }),
  } as unknown as PhoneServers
  const tell = (over: Partial<PhoneServer>) =>
    act(async () => {
      now = make(over)
      for (const listener of heard) listener()
    })
  return { servers, started, tell }
}

async function draw(what: ReactNode) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(what))
  return node
}

test('the agents a server of this phone lacks are offered, then their install, then nothing', async () => {
  const [has, ...lacks] = PHONE_AGENTS
  const { servers, tell } = shell({ phase: 'running', agents: [has] })
  const node = await draw(<PhoneAgentsOffer servers={servers} id="s1" marks={{}} />)
  const offered = () =>
    [...node.querySelectorAll('.lx-first-row-label')].map((each) => each.textContent)
  expect(node.querySelector('h2')?.textContent).toBe('Add to this phone')
  expect(offered()).toEqual(lacks.map((id) => `The ${id}`))
  await tell({ phase: 'installing', agents: [has], job: { steps: [] } as never })
  expect(node.querySelector('h2')?.textContent).toBe('Adding to this phone')
  expect(offered()).toEqual([])
  await tell({ phase: 'running', agents: PHONE_AGENTS })
  expect(node.innerHTML).toBe('')
})

test('another computer is offered nothing', async () => {
  const { servers } = shell({ phase: 'running' })
  const node = await draw(<PhoneAgentsOffer servers={servers} id="far" marks={{}} />)
  expect(node.innerHTML).toBe('')
})

test('a stopped server covers its chat until it runs, and the chat that gave up connects again', async () => {
  const { servers, started, tell } = shell({ phase: 'stopped' })
  let again = 0
  const node = await draw(
    <StoppedCover
      servers={servers}
      id="s1"
      connection="failed"
      reconnect={() => void (again += 1)}
    />,
  )
  expect(node.querySelector('[role="status"]')?.textContent).toContain('Phone is stopped')
  await act(async () => node.querySelector('button')?.click())
  expect(started).toEqual(['s1'])
  expect(again).toBe(0)
  await tell({ phase: 'running' })
  expect(node.innerHTML).toBe('')
  expect(again).toBe(1)
})
