/**
 * A problem with localixd offers only what the host does about it: a phone with no install and
 * no log of its own draws Retry alone, where it used to draw Install and Show logs that did
 * nothing when pressed.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Action, ConnectionView, Intent } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { ConnectionScreen } from '../src/home/connection-screen.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'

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

/** The labels of the buttons drawn for a host that does `does`, for a problem with `actions`. */
async function buttons(
  does: readonly Action[],
  actions: readonly Action[] = ['install', 'logs', 'retry'],
): Promise<string[]> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const host = { intents: [], context: [], bindings: {}, dropHint: null, daemon: does }
  const posted: Intent[] = []
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={idleHost()}>
        <AbilitiesProvider value={host}>
          <ConnectionScreen connection={failed(actions)} post={(intent) => posted.push(intent)} />
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return [...root.querySelectorAll('button')].map((button) => button.textContent ?? '')
}

test('a host that only retries draws Retry alone', async () => {
  expect(await buttons(['retry', 'settings'])).toEqual(['Retry'])
})

test('a host that does everything draws every action of the problem', async () => {
  expect(await buttons(['install', 'logs', 'retry'])).toHaveLength(3)
})

test("a host that does none of the problem's actions offers its own way on", async () => {
  const drawn = await buttons(['retry', 'settings'], ['install', 'logs'])
  expect(drawn).toHaveLength(2)
  expect(drawn[0]).toBe('Retry')
})

test('a host that does nothing about localixd draws no button', async () => {
  expect(await buttons([])).toEqual([])
})
