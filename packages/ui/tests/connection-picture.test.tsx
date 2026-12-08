/**
 * The first screen a product shows while localixd is not installed opens with that product's own
 * picture, the one its welcome draws, so every product's first run looks alike; a problem after
 * that keeps its quiet mark.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Action, ConnectionView } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { AbilitiesProvider } from '../src/abilities.tsx'
import { ConnectionScreen } from '../src/home/connection-screen.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import type { Product } from '../src/welcome/products.ts'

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

function idleHost(): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return idle() as UiHost
}

async function drawn(here: Product | undefined, connection: ConnectionView): Promise<Element> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const daemon: readonly Action[] = ['retry']
  const abilities = { intents: [], context: [], bindings: {}, dropHint: null, daemon }
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={idleHost()}>
        <AbilitiesProvider value={abilities}>
          <SlotsProvider value={here === undefined ? {} : { here }}>
            <ConnectionScreen connection={connection} post={() => undefined} />
          </SlotsProvider>
        </AbilitiesProvider>
      </HostProvider>,
    )
  })
  return root as unknown as Element
}

const missing: ConnectionView = { ...EMPTY_STATE.connection, phase: 'missing', problem: null }
const failed: ConnectionView = {
  ...EMPTY_STATE.connection,
  phase: 'failed',
  problem: { title: 'localixd stopped', detail: 'Start it again.', actions: ['retry'] },
}

test('a first run opens with the picture of the product it is in', async () => {
  const root = await drawn('vscode', missing)
  const picture = root.querySelector('svg.lx-connection-picture')
  expect(picture).not.toBeNull()
  expect(picture?.getAttribute('aria-hidden')).toBe('true')
  expect(root.textContent).toContain('Install the Localix daemon')
})

test('a problem after the first run keeps its quiet mark', async () => {
  const root = await drawn('vscode', failed)
  expect(root.querySelector('.lx-connection-picture')).toBeNull()
  expect(root.querySelector('.lx-connection-mark')).not.toBeNull()
})

test('a host that names no product keeps the mark', async () => {
  const root = await drawn(undefined, missing)
  expect(root.querySelector('.lx-connection-picture')).toBeNull()
})
