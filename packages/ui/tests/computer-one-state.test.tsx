/**
 * The computer the window is on reads one state everywhere (TERM-150, found on Android): with its
 * remote access off, its row in Settings › Computers, its own page and the window's waiting words
 * all say so, never "In use" over a computer that cannot answer nor "Connecting…" on its page
 * while the window says why it waits for nothing. "In use" is for the computer in use that
 * answers.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'
import type { ComputerState, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import type { UiHost } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { MachinesPage } from '../src/machines/machines-page.tsx'
import { machineRows } from '../src/machines/machine-rows.ts'
import { UiScope } from '../src/scope.tsx'
import { askMachine } from '../src/workspace/settings-at.ts'
import { stopRoute } from '../src/workspace/window-router.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
const roots: Root[] = []
afterEach(async () => {
  stopRoute()
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})

/** The window reaching its computer again: the connection is starting. */
const STARTING: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'starting' },
}
const READY: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready' },
}

const slotWith = (state: ComputerState): MachinesSlot => ({
  list: [
    { id: 'm1', name: 'Studio', detail: '', way: 'relay', state, admission: 'account' },
    {
      id: 'm2',
      name: 'Build box',
      detail: '',
      way: 'relay',
      state: { kind: 'ready' },
      admission: 'account',
    },
  ],
  current: 'm1',
  pick: () => undefined,
  self: 'This browser',
})

/** A host that answers every call with nothing. */
const quiet = (): UiHost =>
  ({ post: () => undefined, listen: () => () => undefined }) as unknown as UiHost

async function pageOf(state: ViewState, computer: ComputerState): Promise<HTMLElement> {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)
  await act(async () =>
    root.render(
      <UiScope
        state={state}
        host={quiet()}
        place="sidebar"
        slots={{ machines: slotWith(computer) }}
      >
        <MachinesPage state={state} />
      </UiScope>,
    ),
  )
  return node
}

test('the row of the computer in use says its state when it cannot answer', () => {
  const rows = machineRows(slotWith({ kind: 'remote_off' }).list, [], 'm1', Date.now())
  expect(rows[0]?.word).toBe('Remote access off')
  expect(rows[0]?.status).not.toBe('here')
})

test('the row of the computer in use that answers says In use', () => {
  const rows = machineRows(slotWith({ kind: 'ready' }).list, [], 'm1', Date.now())
  expect(rows[0]?.word).toBe('In use')
})

test('the page of the computer in use with remote access off says what the window says', async () => {
  const node = await pageOf(STARTING, { kind: 'remote_off' })
  act(() => askMachine('m1'))
  const text = node.textContent ?? ''
  expect(text).toContain('Remote access is off')
  expect(text).toContain('Turn it on in Localix Code on Studio.')
  expect(text).not.toContain('Connecting…')
})

test('the page of the computer in use that answers keeps its own state', async () => {
  const node = await pageOf(READY, { kind: 'ready' })
  act(() => askMachine('m1'))
  expect(node.textContent ?? '').not.toContain('Remote access is off')
})
