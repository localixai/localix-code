/**
 * The phone's first server set up as a flow: the install plan's steps as the shell reports them,
 * the one under way saying what it does now; a stop says why and offers Retry; once the server
 * runs with all it was given the flow ends on the seal and what it holds, and Open Chat opens the
 * chat (by itself when its ring runs out); Skip for Now opens it sooner.
 */
import type { PhoneJob, PhoneServer, PhoneServers } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { FirstInstall } from '../src/first-run/first-install.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
MotionGlobalConfig.skipAnimations = true
afterAll(() => page.happyDOM.close())

const JOB: PhoneJob = {
  share: 0.2,
  steps: [
    {
      step: 'ubuntu',
      agent: null,
      label: 'Ubuntu 24.04',
      state: 'done',
      done: 1,
      detail: null,
      why: null,
    },
    {
      step: 'tools',
      agent: null,
      label: 'System tools',
      state: 'running',
      done: 0.4,
      detail: 'Unpacking 96 of 412 packages',
      why: null,
    },
    {
      step: 'start',
      agent: null,
      label: 'Start',
      state: 'waiting',
      done: null,
      detail: null,
      why: null,
    },
  ],
}

const SERVER: PhoneServer = {
  id: 's1',
  name: 'This Phone',
  agents: ['claude', 'codex'],
  port: null,
  phase: 'installing',
  why: null,
  job: JOB,
  installed: false,
  versions: {
    ubuntu: '24.04',
    node: null,
    localixd: '0.9.0',
    system: null,
    agents: {},
    refused: null,
  },
  offer: { layers: [], urgent: false },
  waiting: false,
}

async function render() {
  page.document.body.innerHTML = ''
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  let state = { servers: [SERVER] as readonly PhoneServer[] }
  const listeners = new Set<() => void>()
  const started: string[] = []
  const servers = {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => state,
    start: (id: string) => {
      started.push(id)
      return Promise.resolve()
    },
  } as unknown as PhoneServers
  const set = (server: PhoneServer) =>
    act(async () => {
      state = { servers: [server] }
      for (const listener of listeners) listener()
    })
  const opened: string[] = []
  await act(async () =>
    root.render(<FirstInstall servers={servers} id="s1" ready={(id) => opened.push(id)} />),
  )
  return { root, set, opened, started }
}

const text = () => page.document.body.textContent ?? ''
/** A button by its words: a button that presses itself counts its seconds beside them, unread. */
/** What a found element is to these helpers: its words, and its label's. */
interface Worded {
  readonly textContent: string | null
  querySelector(selector: string): { readonly textContent: string | null } | null
}
const named = (each: Worded) =>
  (each.querySelector('.lx-button-label')?.textContent ?? each.textContent ?? '').trim()
const press = (words: string) =>
  act(async () => {
    const found = [...page.document.querySelectorAll('button')].find(
      (each) => named(each) === words,
    )
    if (found === undefined) throw new Error(`no button ${words}: ${text()}`)
    ;(found as unknown as HTMLButtonElement).click()
  })

test('the plan runs step by step, the one under way saying what it does', async () => {
  const flow = await render()
  expect(text()).toContain('Installing Ubuntu')
  expect(text()).toContain('Unpacking 96 of 412 packages')
  expect(page.document.querySelectorAll('.lx-flow-bars > [role="progressbar"]')).toHaveLength(3)
  expect(page.document.querySelector('.lx-seal')).toBeNull()
  await press('Skip for Now')
  expect(flow.opened).toEqual(['s1'])
  await act(async () => flow.root.unmount())
})

test('a stop says why and offers Retry', async () => {
  const flow = await render()
  await flow.set({ ...SERVER, phase: 'failed', why: 'No room left on the phone.' })
  expect(text()).toContain('No room left on the phone.')
  await press('Retry')
  expect(flow.started).toEqual(['s1'])
  await act(async () => flow.root.unmount())
})

test('a server that runs ends on the seal, and Open Chat opens the chat', async () => {
  const flow = await render()
  await flow.set({ ...SERVER, phase: 'running', installed: true })
  expect(page.document.querySelector('.lx-seal')).not.toBeNull()
  expect(text()).toContain('This Phone is ready')
  expect(text()).toContain('Ubuntu 24.04 · localixd 0.9.0 · 2 agents')
  expect(flow.opened).toEqual([])
  await press('Open Chat')
  expect(flow.opened).toEqual(['s1'])
  await act(async () => flow.root.unmount())
})
