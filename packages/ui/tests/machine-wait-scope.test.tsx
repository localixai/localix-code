/**
 * Why a place has nothing yet holds in every scope of a window (TERM-150): the chat's pane draws
 * its own scope inside the workspace's, with slots of its own (its places), and must still read
 * the window's word for its computer. A new chat in a project on a computer whose remote access
 * went off says so in its middle and draws no composer's skeleton, for each of the three states;
 * while an answer is truly on its way the skeleton stands.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'
import type { ComputerState, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { DraftScreen } from '../src/home/draft-screen.tsx'
import type { UiHost } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { UiScope } from '../src/scope.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

const roots: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})

/** A host that answers every call with nothing. */
function quiet(): UiHost {
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  return new Proxy(idle() as object, {
    get: (_target, key) =>
      key === 'readDraft'
        ? () => ({ text: '', parts: [] })
        : key === 'listen'
          ? () => () => undefined
          : idle(),
  }) as UiHost
}

/** A new chat in a project, its computer being reached again. */
const IN_A_PROJECT: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'starting' },
  workspace: {
    ...EMPTY_STATE.workspace,
    folders: [{ path: '/Users/ana/localixai', name: 'localixai' }],
  },
}

const slotWith = (state: ComputerState): MachinesSlot => ({
  list: [{ id: 'm1', name: 'Studio', detail: '', way: 'relay', state, admission: 'account' }],
  current: 'm1',
  pick: () => undefined,
  self: 'This browser',
})

/** The chat as the workspace draws it: its own scope, slots of its own, inside the window's. */
async function chatIn(state: ComputerState): Promise<HTMLElement> {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  roots.push(root)
  const host = quiet()
  await act(async () =>
    root.render(
      <UiScope
        state={IN_A_PROJECT}
        host={host}
        place="sidebar"
        slots={{ machines: slotWith(state) }}
      >
        <UiScope state={IN_A_PROJECT} host={host} place="sidebar" slots={{ ownAccount: true }}>
          <DraftScreen state={IN_A_PROJECT} />
        </UiScope>
      </UiScope>,
    ),
  )
  return node
}

const HOUR = 3_600_000
const CASES: readonly (readonly [string, ComputerState, string])[] = [
  ['remote access off', { kind: 'remote_off' }, 'Remote access is off'],
  ['offline', { kind: 'offline', seen: Date.now() - HOUR }, 'Studio is offline'],
  ['an older version', { kind: 'needs_update' }, 'Studio needs an update'],
]

for (const [name, state, title] of CASES)
  test(`a chat inside the window’s scope says ${name}, and draws no composer’s skeleton`, async () => {
    const node = await chatIn(state)
    expect(node.querySelector('[role="status"]')?.textContent).toContain(title)
    expect(node.querySelector('.lx-skeleton, .lx-skeleton-composer')).toBeNull()
  })

test('while an answer is truly on its way, the chat stands as skeletons', async () => {
  const node = await chatIn({ kind: 'ready' })
  expect(node.querySelector('.lx-skeleton-composer')).not.toBeNull()
})
