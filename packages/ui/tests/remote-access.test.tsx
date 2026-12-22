/**
 * Remote access of the computer the window runs on (TERM-150), as a person sees it and presses
 * it: one model, only where the host runs that computer and localixd says it; Settings › This
 * Computer's switch with what it does, what the link is doing while on, and Open on Your Phone…
 * with the address and its QR code (the composer's agent options carry the same, as a page of their
 * menu: `agent-options.test.tsx`). It sends the one intent and names neither the engine nor the
 * relay.
 * The address a phone opens is the host's account's (`MachinesSlot.opensAt`): a build for the local
 * stand shows the stand's, and a host that names none offers no Open on Your Phone….
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, RemoteAccessView, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { RemoteAccessProvider, remoteIn } from '../src/machines/remote-access.tsx'
import { ThisComputerSection } from '../src/machines/this-computer-section.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
beforeAll(() => {
  Object.assign(globalThis, {
    SVGElement: page.SVGElement,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
  })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(() => page.happyDOM.close())

const OFF: RemoteAccessView = { on: false, link: 'offline' }
const ON: RemoteAccessView = { on: true, link: 'connected' }

function stateOf(remote: RemoteAccessView | null): ViewState {
  return {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    account: { ...EMPTY_STATE.account, state: 'signedIn', remote },
  }
}

/** Where the stand's page is opened from another device, as its host names it. */
const STAND = 'http://localhost:8787/code'

const slotOf = (way: 'this' | 'local' | 'relay' | 'phone'): MachinesSlot => ({
  list: [{ id: 'm', name: 'Studio', detail: '', way }],
  current: 'm',
  pick: () => undefined,
  opensAt: STAND,
})

/** Remote access as the ui's scope works it out, on a computer that answers. */
const remoteOf = (remote: RemoteAccessView | null, machines?: MachinesSlot) =>
  remoteIn(stateOf(remote).account, 'ready', machines)

test('remote access is the host’s own computer’s alone, where localixd says it', () => {
  expect(remoteOf(OFF)).toEqual({
    on: false,
    link: 'offline',
    phone: false,
    address: null,
    account: 'in',
    signInPage: null,
  })
  expect(remoteOf(ON, slotOf('this'))?.on).toBe(true)
  expect(remoteOf(ON, slotOf('this'))?.address).toBe(STAND)
  expect(remoteOf(ON, slotOf('phone'))?.phone).toBe(true)
  // A browser on that computer, or any device from afar, cannot turn it on: there is none.
  expect(remoteOf(ON, slotOf('local'))).toBeNull()
  expect(remoteOf(ON, slotOf('relay'))).toBeNull()
  // A localixd that does not say it (its relay off, or older) has none to show.
  expect(remoteOf(null)).toBeNull()
})

function draw(
  remote: RemoteAccessView | null,
  node: ReactNode,
  machines: MachinesSlot | null = slotOf('this'),
) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{}}>
          <RemoteAccessProvider value={remoteOf(remote, machines ?? undefined)}>
            {node}
          </RemoteAccessProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  const done = () => {
    act(() => root.unmount())
    element.remove()
  }
  return { element, posted, done }
}

const buttons = (): HTMLButtonElement[] =>
  Array.from(page.document.body.querySelectorAll('button')) as unknown as HTMLButtonElement[]

const named = (words: string) =>
  buttons().find((button) => (button.textContent ?? '').includes(words))

test('This Computer: off, the switch says what it does and turns it on', () => {
  const { element, posted, done } = draw(OFF, <ThisComputerSection />)
  const toggle = element.querySelector('[role="switch"]') as unknown as HTMLButtonElement
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(element.textContent).toContain('Remote Access')
  expect(element.textContent).toContain('from your phone or another browser')
  expect(element.textContent).not.toContain('Open on Your Phone…')
  act(() => toggle.click())
  expect(posted).toEqual([{ type: 'remote.set', on: true }])
  done()
})

test('This Computer: on, it says what the link is doing and opens on a phone', () => {
  const { element, posted, done } = draw(ON, <ThisComputerSection />)
  expect(element.textContent).toContain('Your other devices can reach this computer.')
  act(() => named('Open on Your Phone…')?.click())
  const code = page.document.body.querySelector('.lx-address-code')
  expect(code?.querySelector('svg path')?.getAttribute('d')).toMatch(/^M\d/)
  // The host's account's address, never one the ui holds.
  expect(code?.textContent).toBe('localhost:8787/code')
  expect(code?.querySelector('svg')?.getAttribute('aria-label')).toBe(`QR code of ${STAND}`)
  act(() => named('Done')?.click())
  act(() => (element.querySelector('[role="switch"]') as unknown as HTMLButtonElement).click())
  expect(posted).toEqual([{ type: 'remote.set', on: false }])
  for (const word of ['localixd', 'relay', 'daemon'])
    expect(element.textContent).not.toContain(word)
  done()
})

test('a host that names no address offers no Open on Your Phone…', () => {
  const section = draw(ON, <ThisComputerSection />, null)
  expect(section.element.querySelector('[role="switch"]')).not.toBeNull()
  expect(named('Open on Your Phone…')).toBeUndefined()
  section.done()
})

test('This Computer stands empty where the window cannot turn it on', () => {
  const { element, done } = draw(null, <ThisComputerSection />)
  expect(element.querySelector('[role="switch"]')).toBeNull()
  done()
})
