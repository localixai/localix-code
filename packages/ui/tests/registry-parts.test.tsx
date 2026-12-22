/**
 * The ACP registry on Settings › Agents holds every agent it offers for the machine, the ones
 * the daemon ranks first at its head and those that cannot be installed here after the rest, each
 * saying why in plain words; it is drawn in parts, the next part as the person reaches the last
 * row drawn (an observer on that row: an event, never a timer), and a search finds any agent of
 * the whole list, drawn or not.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { HarnessId, RegistryAgentView, ViewState } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentCatalog } from '../src/home/agent-catalog.tsx'
import { AgentsPanel } from '../src/home/agents-panel.tsx'
import { AHEAD, shelvesOf } from '../src/home/registry-list.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

/** The observers the list made, each with the rows it watches, so a test reaches the end. */
const watching: { readonly seen: (hit: boolean) => void; readonly rows: Element[] }[] = []
globalThis.IntersectionObserver = class {
  readonly rows: Element[] = []
  constructor(callback: (entries: { isIntersecting: boolean; target: Element }[]) => void) {
    watching.push({
      rows: this.rows,
      seen: (hit) => callback(this.rows.map((target) => ({ isIntersecting: hit, target }))),
    })
  }
  observe(row: Element) {
    this.rows.push(row)
  }
  disconnect() {
    this.rows.length = 0
  }
  unobserve() {}
  takeRecords() {
    return []
  }
} as unknown as typeof IntersectionObserver

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  watching.length = 0
  document.body.innerHTML = ''
})

const id = (raw: string): HarnessId =>
  harnessId(raw) ??
  (() => {
    throw new Error(raw)
  })()

const agent = (n: number, unavailable: string | null = null): RegistryAgentView => ({
  id: id(`agent-${n}`),
  name: `Agent ${n}`,
  version: '1.0.0',
  description: null,
  icon: null,
  install: unavailable === null ? 'npm package, SHA-512 checked, run with node' : null,
  unavailable,
  added: false,
})

const NO_SUM =
  'agent-2 cannot be installed here: its darwin-aarch64 build has no checksum, so it is not used, and no npm package'

/** Forty agents as the daemon ranks them; the second cannot be installed here. */
const REGISTRY = Array.from({ length: 40 }, (_, at) => agent(at + 1, at === 1 ? NO_SUM : null))

async function drawn(denied: readonly string[] = []) {
  const state: ViewState = {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready', denied },
    agents: { ...EMPTY_STATE.agents, catalog: 'ready', available: REGISTRY },
  }
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  await act(async () => {
    root?.render(
      <HostProvider value={idle() as UiHost}>
        <AgentsPanel state={state} />
      </HostProvider>,
    )
  })
  return node
}

const names = (node: Element) =>
  Array.from(
    node.querySelectorAll('.lx-agents-registry .lx-agents-name'),
    (each) => each.firstChild?.textContent ?? '',
  )

test('the ranked head is drawn first, the next part some rows before its end', async () => {
  const node = await drawn()
  const first = names(node)
  expect(first[0]).toBe('Agent 1')
  expect(first[1]).toBe('Agent 3')
  expect(first.length).toBeLessThan(39)
  const [last] = watching.at(-1)?.rows ?? []
  expect(last?.textContent).toContain(first.at(-1 - AHEAD) ?? '')
  await act(async () => watching.at(-1)?.seen(true))
  expect(names(node).length).toBeGreaterThan(first.length)
})

test('every agent is reached, the one that cannot be installed last, saying why plainly', async () => {
  const node = await drawn()
  for (let turn = 0; turn < 10; turn += 1) await act(async () => watching.at(-1)?.seen(true))
  const all = names(node)
  expect(all).toHaveLength(40)
  expect(all.at(-1)).toBe('Agent 2')
  const own = node.querySelector('[aria-label="Install It Yourself"]')
  const why = own?.querySelector('.lx-agents-how')
  expect(why?.textContent).toBe('No build that can be verified here')
  expect(why?.getAttribute('title')).toBe(
    'Can’t be installed here: its build for this computer (darwin-aarch64) has no checksum to ' +
      'verify it, and it has no npm package.',
  )
})

test('a search finds an agent past the part drawn', async () => {
  const node = await drawn()
  const field = node.querySelector<HTMLInputElement>('input[aria-label="Search the registry"]')
  if (!field) throw new Error('no search')
  await act(async () => typeInto(field, 'Agent 37'))
  expect(names(node)).toEqual(['Agent 37'])
})

test('every agent of the registry is on one shelf: to add, here already, or to install oneself', () => {
  const shelves = shelvesOf(REGISTRY, (each) => each.name === 'Agent 5', true)
  expect(shelves.map((shelf) => [shelf.key, shelf.agents.length])).toEqual([
    ['add', 38],
    ['here', 1],
    ['own', 1],
  ])
  expect(shelvesOf([agent(1)], () => false, true).map((shelf) => shelf.key)).toEqual(['add'])
})

test('an agent being added keeps its row where it was pressed, with its progress and no Add', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  const agents = {
    ...EMPTY_STATE.agents,
    catalog: 'ready' as const,
    available: [agent(1), agent(3)],
    busy: { [id('agent-3')]: 'add' as const },
  }
  await act(async () =>
    root?.render(
      <HostProvider value={{ post: () => undefined } as unknown as UiHost}>
        <AgentCatalog agents={agents} harnesses={[]} query="" />
      </HostProvider>,
    ),
  )
  expect(names(node)).toEqual(['Agent 1', 'Agent 3'])
  expect(node.querySelector('[role="progressbar"]')).not.toBeNull()
  expect(node.querySelector('[aria-label="Add Agent 3"]')).toBeNull()
})

test('adding by a command is offered only where this device may name a program to run there', async () => {
  for (const [denied, offered] of [
    [[], true],
    [['mcp.local'], false],
  ] as const) {
    const node = await drawn(denied)
    expect(names(node)[0]).toBe('Agent 1')
    expect(node.querySelector('[aria-label="Add by command"]') !== null).toBe(offered)
    for (let turn = 0; turn < 10; turn += 1) await act(async () => watching.at(-1)?.seen(true))
    const own = node.querySelector('[aria-label="Install It Yourself"] .lx-agents-said')
    expect(own?.textContent).toContain('These cannot be installed for you on this computer.')
    expect(own?.textContent?.includes('add it by its command')).toBe(offered)
    const field = node.querySelector<HTMLInputElement>('input[aria-label="Search the registry"]')
    if (!field) throw new Error('no search')
    await act(async () => typeInto(field, 'nothing by this name'))
    expect(node.textContent).toContain('No agent matches.')
    expect(node.textContent?.includes('added by its command')).toBe(offered)
    expect(node.querySelector('[aria-label="Add by command"]') !== null).toBe(offered)
    await act(async () => root?.unmount())
  }
})
