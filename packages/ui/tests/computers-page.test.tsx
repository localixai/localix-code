/**
 * Settings › Computers (TERM-150): one list, a row per computer with its name and its state in
 * words (never the way to it, a version or an id); a computer's page with its state and the one
 * thing to do, Remove from Account for one that is not connected, and the version and the log
 * under a closed Advanced. A computer that admits by the account has no Devices page; one that
 * admits by the log keeps it under Advanced. The page of the computer the window runs on holds
 * the host's own section first (`ThisComputerSection`).
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { MachinesPage } from '../src/machines/machines-page.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { stopRoute } from '../src/workspace/window-router.ts'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())
afterEach(() => stopRoute())

const HOUR = 3_600_000
const READY: ViewState = {
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase: 'ready' },
}

function slotOf(more: Partial<MachinesSlot> = {}): MachinesSlot {
  return {
    list: [
      {
        id: 'here',
        name: 'This Computer',
        detail: 'Studio',
        way: 'this',
        version: '0.11.0',
        state: { kind: 'ready' },
        admission: 'account',
      },
      {
        id: 'away',
        name: 'Build box',
        detail: 'box.local',
        way: 'relay',
        version: '0.11.0',
        state: { kind: 'offline', seen: Date.now() - 2 * HOUR },
        admission: 'account',
      },
      {
        id: 'off',
        name: 'Laptop',
        detail: 'laptop.local',
        way: 'relay',
        state: { kind: 'remote_off' },
        admission: 'account',
      },
    ],
    current: 'here',
    pick: () => undefined,
    ...more,
  }
}

function draw(state: ViewState, slot: MachinesSlot) {
  const host = { post: () => undefined } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ machines: slot }}>
          <MachinesPage state={state} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { element, done: () => act(() => root.unmount()) }
}

const press = (within: { querySelectorAll: (q: string) => ArrayLike<unknown> }, words: string) =>
  act(() =>
    (Array.from(within.querySelectorAll('button')) as HTMLButtonElement[])
      .find(
        (button) =>
          (button.querySelector('.lx-setting-line') ?? button.querySelector('.lx-setting-name'))
            ?.textContent === words || button.textContent === words,
      )
      ?.click(),
  )

test('a row per computer says its name and its state in words, nothing of the way to it', () => {
  const { element, done } = draw(READY, slotOf())
  const text = element.textContent ?? ''
  expect(text).toContain('In use')
  expect(text).toContain('Offline')
  expect(text).toContain('Last seen 2 h ago')
  expect(text).toContain('Remote access off')
  for (const word of ['Through the relay', 'localixd', 'box.local'])
    expect(text).not.toContain(word)
  done()
})

test('a computer away says what to do there, and leaves the account once asked', async () => {
  const removed: string[] = []
  const slot = slotOf({
    remove: (id) => {
      removed.push(id)
      return Promise.resolve('removed' as const)
    },
  })
  const { element, done } = draw(READY, slot)
  press(element, 'Build box')
  expect(element.textContent).toContain('Open Localix Code on Build box.')
  expect(element.textContent).not.toContain('Open in This Window')
  press(element, 'Remove from Account…')
  expect(removed).toEqual([])
  const yes = (
    Array.from(page.document.body.querySelectorAll('button')) as unknown as HTMLButtonElement[]
  )
    .filter((button) => button.textContent === 'Remove')
    .at(-1)
  await act(async () => yes?.click())
  expect(removed).toEqual(['away'])
  done()
})

test('a connected computer is not removed from here: it says to turn it off there', () => {
  const { element, done } = draw(READY, slotOf({ remove: () => Promise.resolve('removed') }))
  press(element, 'This Computer')
  expect(element.textContent).not.toContain('Remove from Account…')
  done()
})

test('the version waits under Advanced; a computer let in by the account has no Devices', () => {
  const { element, done } = draw(READY, slotOf())
  press(element, 'This Computer')
  expect(element.textContent).not.toContain('Devices')
  const advanced = element.querySelector('.lx-fold-line')
  expect(advanced?.textContent).toBe('Advanced')
  expect(advanced?.getAttribute('aria-expanded')).toBe('false')
  act(() => (advanced as unknown as HTMLElement).click())
  expect(element.textContent).toContain('About This Computer')
  expect(element.textContent).not.toContain('Devices')
  done()
})

test('a computer that admits by the log keeps its Devices under Advanced', () => {
  const slot = slotOf()
  const [first, ...rest] = slot.list
  if (first === undefined) throw new Error('no computer')
  const log = { ...slot, list: [{ ...first, admission: 'log' as const }, ...rest] }
  const { element, done } = draw(READY, log)
  press(element, 'This Computer')
  act(() => (element.querySelector('.lx-fold-line') as unknown as HTMLElement).click())
  expect(element.textContent).toContain('Devices')
  done()
})

test('the page of the computer the window runs on holds the host’s own section first', () => {
  const { element, done } = draw(READY, slotOf())
  press(element, 'This Computer')
  expect(element.querySelector('[data-section="this-computer"]')).not.toBeNull()
  press(element, 'Back')
  done()
})
