/**
 * A problem with localixd offers only what the host does about it: a phone with no install and
 * no log of its own draws Retry alone, where it used to draw Install and Show logs that did
 * nothing when pressed. A system localixd is not published for offers nothing to press.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Action, ConnectionView, Intent } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { ConnectionScreen } from '../src/home/connection-screen.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

/** A host whose members all do nothing. */
function idleHost(): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return idle() as UiHost
}

/** A connection that failed with a problem offering `actions`. */
const failed = (actions: readonly Action[]): ConnectionView => ({
  ...EMPTY_STATE.connection,
  phase: 'failed',
  problem: {
    title: 'localixd 0.6.1 is older than this client needs',
    detail: 'Update the one that is older.',
    actions: [...actions],
  },
})

/** The screen drawn for `connection` by a host that does `does`. */
async function drawn(does: readonly Action[], connection: ConnectionView): Promise<Element> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const host = { intents: [], context: [], bindings: {}, dropHint: null, daemon: does }
  const posted: Intent[] = []
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={idleHost()}>
        <AbilitiesProvider value={host}>
          <ConnectionScreen connection={connection} post={(intent) => posted.push(intent)} />
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return root as unknown as Element
}

/** The labels of the buttons drawn for a host that does `does`, for a problem with `actions`. */
async function buttons(
  does: readonly Action[],
  actions: readonly Action[] = ['install', 'logs', 'retry'],
): Promise<string[]> {
  const root = await drawn(does, failed(actions))
  return [...root.querySelectorAll('.lx-connection-actions button')].map(
    (button) => button.textContent ?? '',
  )
}

/** The command drawn to copy for an old localixd, for a host that does `does`. */
const command = async (does: readonly Action[]) =>
  (await drawn(does, failed(['install', 'logs']))).querySelector('.lx-connection-command')
    ?.textContent

test('an old localixd shows the command that updates it, where the host does not itself', async () => {
  expect(await command(['retry', 'settings'])).toContain('install.sh')
  expect(await command(['install', 'logs'])).toBeUndefined()
})

test('a host that only retries draws Retry alone', async () => {
  expect(await buttons(['retry', 'settings'])).toEqual(['Retry'])
})

test('a host that does everything draws every action of the problem', async () => {
  expect(await buttons(['install', 'logs', 'retry'])).toHaveLength(3)
})

test("a host that does none of the problem's actions offers its own way on", async () => {
  const labels = await buttons(['retry', 'settings'], ['install', 'logs'])
  expect(labels).toHaveLength(2)
  expect(labels[0]).toBe('Retry')
})

test('a host that does nothing about localixd draws no button', async () => {
  expect(await buttons([])).toEqual([])
})

// localixd not published for this system is a fact to read, not an error to fix: no button to
// retry or install, no install command to copy, not announced as an alert; one link to read more.
test('a system localixd does not run on yet is told calmly, with a link and nothing to press', async () => {
  const root = await drawn(['install', 'install-terminal', 'retry', 'settings', 'logs'], {
    ...EMPTY_STATE.connection,
    phase: 'missing',
    problem: {
      title: 'localixd does not run on Windows yet',
      detail: 'It is published for macOS (arm64, x64) and Linux (arm64, x64).',
      actions: [],
      link: { label: 'About localixd', url: 'https://localixd.localix.ai/' },
      settled: true,
    },
  })
  expect(root.querySelectorAll('button')).toHaveLength(0)
  expect(root.querySelector('.lx-command')).toBeNull()
  expect(root.querySelector('[role="alert"]')).toBeNull()
  expect(root.querySelector('h1')?.textContent).toBe('localixd does not run on Windows yet')
  const link = root.querySelector('a')
  expect(link?.textContent).toBe('About localixd')
  expect(link?.getAttribute('href')).toBe('https://localixd.localix.ai/')
})
