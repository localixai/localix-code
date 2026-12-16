/**
 * A device asking this machine's owner, as the person on the machine sees it: the ui's one
 * dialog naming the device and what it asks, for how long Allow holds (once unless the person
 * chooses the connection or for good) and Deny; closing it refuses nothing (the question is put
 * away and the next one shows; the Event Center's row brings it back); one ask at a time, none
 * drawn when none waits.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import type { DevicesView, Intent } from '@localix-code/contracts'

import { AccessAsks } from '../src/home/access-ask.tsx'
import { reviewJoins } from '../src/home/join-hold.ts'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'

let window: Window
let root: Root

beforeEach(() => {
  window = new Window()
  Object.assign(globalThis, {
    window,
    document: window.document,
    HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement,
    KeyboardEvent: window.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  const element = window.document.createElement('div') as unknown as HTMLElement
  window.document.body.append(element as never)
  root = createRoot(element)
})

afterEach(async () => {
  await act(async () => root.unmount())
  await window.happyDOM.close()
})

const ASKED: DevicesView = {
  read: false,
  devices: [],
  asks: [
    { id: '77', device: 'Chrome on Mac', capability: 'terminals.shell', folder: '/work/alpha' },
    { id: '78', device: 'Pixel 9', capability: 'terminals.shell', folder: null },
  ],
}

async function draw(devices: DevicesView): Promise<Intent[]> {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <AccessAsks devices={devices} machine="okak’s MacBook Pro" />
      </HostProvider>,
    ),
  )
  return posted
}

const card = () => window.document.querySelector('[role="alertdialog"]')
/** The choice that is on, by its words. */
const chosen = () => card()?.querySelector('[role="radio"][aria-checked="true"]')?.textContent
const press = (words: string) =>
  act(async () =>
    [...(card()?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent === words)
      ?.click(),
  )

test('the first ask names the device, what it asks and where; Allow answers it this once', async () => {
  const posted = await draw(ASKED)
  expect(card()?.textContent).toContain('Allow Chrome on Mac to Open a Terminal?')
  expect(card()?.textContent).toContain('a terminal in alpha on okak’s MacBook Pro.')
  expect(chosen()).toBe('Once')
  expect(card()?.textContent).toContain('The next one asks again.')
  await press('Allow')
  expect(posted).toEqual([{ type: 'devices.answer', ask: '77', answer: 'once' }])
})

test('the person chooses how long Allow holds, and the line under the choice says what it means', async () => {
  const posted = await draw(ASKED)
  await press('While Connected')
  expect(chosen()).toBe('While Connected')
  expect(card()?.textContent).toContain('Until Chrome on Mac disconnects')
  await press('Always')
  expect(card()?.textContent).toContain('Kept on okak’s MacBook Pro')
  await press('Allow')
  expect(posted).toEqual([{ type: 'devices.answer', ask: '77', answer: 'always' }])
})

test('the choice starts over with each ask: one allowed for good does not carry to the next', async () => {
  const posted = await draw(ASKED)
  await press('While Connected')
  await press('Allow')
  expect(posted).toEqual([{ type: 'devices.answer', ask: '77', answer: 'connection' }])
  await draw({ ...ASKED, asks: ASKED.asks.slice(1) })
  expect(card()?.textContent).toContain('Allow Pixel 9 to Open a Terminal?')
  expect(chosen()).toBe('Once')
})

test('Deny says no, and nothing is drawn while no device asks', async () => {
  const posted = await draw(ASKED)
  await press('Deny')
  expect(posted).toEqual([{ type: 'devices.answer', ask: '77', answer: 'deny' }])
  await draw({ ...ASKED, asks: [] })
  expect(card()).toBeNull()
})

test('closing the dialog refuses nothing: the question is put away until it is asked for again', async () => {
  const posted = await draw(ASKED)
  await act(async () =>
    (card()?.querySelector('[aria-label="Close"]') as HTMLElement | null)?.click(),
  )
  expect(posted).toEqual([])
  // The next device's ask shows; the first one waits, unanswered.
  expect(card()?.textContent).toContain('Allow Pixel 9 to Open a Terminal?')
  await act(async () => reviewJoins())
  expect(card()?.textContent).toContain('Allow Chrome on Mac to Open a Terminal?')
})
