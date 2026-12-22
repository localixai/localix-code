/**
 * Settings › Agents under a finger: the agents on the computer alone, Add an Agent one step away on
 * a page of its own, from which the system's Back returns to them.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HarnessId, HarnessView, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsPanel } from '../src/home/agents-panel.tsx'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

const found: HarnessView = {
  id: 'found-agent' as HarnessId,
  name: 'Found Agent',
  state: 'ready',
  icon: null,
  source: 'detected',
  removable: false,
  signIn: [],
}
const offered = {
  id: 'other-agent' as HarnessId,
  name: 'Other Agent',
  version: '1.2.0',
  description: 'Another agent',
  icon: null,
  install: 'a build for this computer',
  unavailable: null,
  added: false,
}
const state: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready', harnesses: [found] },
  agents: { ...EMPTY_STATE.agents, catalog: 'ready', available: [offered] },
}

test('under a finger the registry is a page of its own, and the system’s Back returns to the agents', async () => {
  const previous = globalThis.matchMedia
  globalThis.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof matchMedia
  let back: (() => void) | null = null
  const useLayer = (open: boolean, close: () => void) => {
    back = open ? close : null
  }
  try {
    const element = document.createElement('div')
    const root = createRoot(element)
    await act(async () =>
      root.render(
        <HostProvider value={{ post: () => undefined } as unknown as UiHost}>
          <SlotsProvider value={{ useLayer }}>
            <AgentsPanel state={state} />
          </SlotsProvider>
        </HostProvider>,
      ),
    )
    const named = (label: string) =>
      [...element.querySelectorAll('button')].find((one) => one.textContent?.includes(label))
    expect(element.textContent).not.toContain('Other Agent')
    await act(async () => named('Add an Agent')?.click())
    expect(element.textContent).toContain('Other Agent')
    expect(element.textContent).not.toContain('Found Agent')
    await act(async () => back?.())
    expect(element.textContent).toContain('Found Agent')
    await act(async () => root.unmount())
  } finally {
    globalThis.matchMedia = previous
  }
})
