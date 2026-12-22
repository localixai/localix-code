/**
 * An agent whose own program is not on the computer, as the model picker and the agents panel say
 * it (TERM-150): what is true ("Codex is not installed on Studio."), the computer named as the
 * window names it, the line that installs it where the daemon has one, How to Install Codex where
 * the agent has a page of its own, and Check Again, which has the computer look for its agents
 * anew. Reinstall is offered only where downloading the agent's adapter again is what helps (an
 * adapter of the registry that speaks a protocol this one cannot), never for a program missing.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { FC } from 'react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { HarnessView, Intent } from '@localix-code/contracts'
import { harnessId } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AgentsProvider } from '../src/agents-context.tsx'
import type { PaneProps } from '../src/composer/model/model-panes.tsx'
import { PANES } from '../src/composer/model/model-panes.tsx'
import type { Pane } from '../src/composer/model/pane.ts'
import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const CODEX =
  harnessId('codex-acp') ??
  (() => {
    throw new Error('codex-acp')
  })()

const codex = (change: Partial<HarnessView>): HarnessView => ({
  id: CODEX,
  name: 'Codex',
  state: 'missing',
  icon: null,
  source: 'installed',
  removable: true,
  signIn: [],
  command: 'codex',
  ...change,
})

const STUDIO: MachinesSlot = {
  list: [{ id: 'm1', name: 'Studio', detail: '', way: 'relay' }],
  current: 'm1',
  pick: () => undefined,
}

async function drawn(pane: Pane, machines?: MachinesSlot, computer: string | null = null) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const View = PANES[pane.kind] as FC<PaneProps<Pane['kind']>>
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => {
    root?.render(
      <HostProvider value={host}>
        <SlotsProvider value={machines ? { machines } : {}}>
          <AgentsProvider
            agents={EMPTY_STATE.agents}
            harnesses={[]}
            draftModel={null}
            favourites={[]}
            computer={computer}
          >
            <View pane={pane} models={null} close={() => undefined} query="" inUse />
          </AgentsProvider>
        </SlotsProvider>
      </HostProvider>,
    )
  })
  return { node, posted }
}

const buttons = (node: Element) =>
  Array.from(node.querySelectorAll('button')).map((each) => each.textContent?.trim())

test('a program missing says it is not installed on the computer the window names', async () => {
  const harness = codex({ install: 'npm i -g @openai/codex', url: 'https://example.com/codex' })
  const { node, posted } = await drawn({ kind: 'not-installed', harness }, STUDIO)
  expect(node.textContent).toContain('Codex is not installed on Studio.')
  expect(node.textContent).toContain('npm i -g @openai/codex')
  const link = node.querySelector('a')
  expect(link?.textContent).toBe('How to Install Codex')
  expect(link?.getAttribute('href')).toBe('https://example.com/codex')
  expect(buttons(node)).not.toContain('Reinstall')
  const again = Array.from(node.querySelectorAll('button')).find(
    (each) => each.textContent?.trim() === 'Check Again',
  )
  await act(async () => again?.click())
  expect(posted).toContainEqual({ type: 'agents.refresh' })
})

test('with no list of computers, the computer is named as it names itself', async () => {
  const { node } = await drawn(
    { kind: 'not-installed', harness: codex({}) },
    undefined,
    'Ana’s Mac',
  )
  expect(node.textContent).toContain('Codex is not installed on Ana’s Mac.')
  // No page of its own, no line: no link, and nothing made up to copy.
  expect(node.querySelector('a')).toBeNull()
  expect(node.querySelector('code')).toBeNull()
  expect(buttons(node)).toContain('Check Again')
})

test('an adapter of the registry that cannot run is offered Reinstall', async () => {
  const harness = codex({ state: 'unsupported' })
  const { node, posted } = await drawn({ kind: 'unavailable', harness }, STUDIO)
  expect(node.textContent).not.toContain('not installed')
  const again = Array.from(node.querySelectorAll('button')).find(
    (each) => each.textContent?.trim() === 'Reinstall',
  )
  await act(async () => again?.click())
  expect(posted).toContainEqual({ type: 'agent.add', id: CODEX, force: true })
})

test('a program it needs that is not the agent itself is named in the daemon’s words, with its page', async () => {
  const harness = codex({
    command: 'node',
    install: 'install Node.js from https://nodejs.org',
    url: 'https://nodejs.org',
  })
  const { node } = await drawn({ kind: 'not-installed', harness }, STUDIO)
  expect(node.textContent).toContain('Codex needs node, which is not installed on Studio.')
  expect(node.textContent).toContain('install Node.js from https://nodejs.org')
  const link = node.querySelector('a')
  expect(link?.textContent).toBe('How to Install node')
  expect(link?.getAttribute('href')).toBe('https://nodejs.org')
})

test('the agent’s own program, by its path, is the agent itself', async () => {
  const harness = codex({ command: '/opt/homebrew/bin/codex', url: 'https://example.com/codex' })
  const { node } = await drawn({ kind: 'not-installed', harness }, STUDIO)
  expect(node.textContent).toContain('Codex is not installed on Studio.')
  expect(node.querySelector('a')?.textContent).toBe('How to Install Codex')
})
