/**
 * Remote access of the computer the window runs on (TERM-150), as a person sees it and presses
 * it: one model, only where the host runs that computer and localixd says it; Settings › This
 * Computer's switch with what it does, what the link is doing while on, and Open on Your Phone…
 * with the address and its QR code; and the composer's quick switch, quiet while off (Remote
 * Access Is Off, its menu a sentence and Turn On), the text's ink while on (its menu Open on Your
 * Phone…, Turn Off, Settings…). Both send the one intent; neither names the engine or the relay.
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

import { RemoteSwitch } from '../src/composer/remote-switch.tsx'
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

test('remote access is the host’s own computer’s alone, where localixd says it', () => {
  expect(remoteIn(stateOf(OFF), {})).toEqual({
    on: false,
    link: 'offline',
    phone: false,
    address: null,
    account: 'in',
    signInPage: null,
  })
  expect(remoteIn(stateOf(ON), { machines: slotOf('this') })?.on).toBe(true)
  expect(remoteIn(stateOf(ON), { machines: slotOf('this') })?.address).toBe(STAND)
  expect(remoteIn(stateOf(ON), { machines: slotOf('phone') })?.phone).toBe(true)
  // A browser on that computer, or any device from afar, cannot turn it on: there is none.
  expect(remoteIn(stateOf(ON), { machines: slotOf('local') })).toBeNull()
  expect(remoteIn(stateOf(ON), { machines: slotOf('relay') })).toBeNull()
  // A localixd that does not say it (its relay off, or older) has none to show.
  expect(remoteIn(stateOf(null), {})).toBeNull()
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
          <RemoteAccessProvider value={remoteIn(stateOf(remote), machines ? { machines } : {})}>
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

/** The open menu's entry whose words are `label`. */
function entry(label: string): HTMLElement | undefined {
  return [...page.document.querySelectorAll('[role="menuitem"]')].find((one) =>
    one.textContent?.includes(label),
  ) as unknown as HTMLElement | undefined
}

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

test('a host that names no address offers no Open on Your Phone…', async () => {
  const section = draw(ON, <ThisComputerSection />, null)
  expect(section.element.querySelector('[role="switch"]')).not.toBeNull()
  expect(named('Open on Your Phone…')).toBeUndefined()
  section.done()
  const quick = draw(ON, <RemoteSwitch />, null)
  await act(async () => (quick.element.querySelector('button') as unknown as HTMLElement).click())
  expect(entry('Open on Your Phone…')).toBeUndefined()
  expect(entry('Turn Off')).toBeDefined()
  quick.done()
})

test('This Computer stands empty where the window cannot turn it on', () => {
  const { element, done } = draw(null, <ThisComputerSection />)
  expect(element.querySelector('[role="switch"]')).toBeNull()
  done()
})

test('the quick switch, off: quiet, its menu a sentence and Turn On', async () => {
  const { element, posted, done } = draw(OFF, <RemoteSwitch />)
  const button = element.querySelector('button') as unknown as HTMLButtonElement
  expect(button.getAttribute('aria-label')).toBe('Remote Access Is Off')
  expect(button.getAttribute('aria-haspopup')).toBe('menu')
  expect(button.dataset['lit']).toBeUndefined()
  await act(async () => button.click())
  expect(page.document.body.textContent).toContain('from your phone or another browser')
  expect(entry('Turn Off')).toBeUndefined()
  await act(async () => entry('Turn On')?.click())
  expect(posted).toEqual([{ type: 'remote.set', on: true }])
  done()
})

test('the quick switch, on: the text’s ink, its menu the link, the phone, Turn Off, Settings', async () => {
  const { element, posted, done } = draw(ON, <RemoteSwitch />)
  const button = element.querySelector('button') as unknown as HTMLButtonElement
  expect(button.getAttribute('aria-label')).toBe('Remote Access Is On')
  expect(button.dataset['lit']).toBe('true')
  await act(async () => button.click())
  expect(page.document.body.textContent).toContain('Your other devices can reach this computer.')
  expect(entry('Open on Your Phone…')).toBeDefined()
  expect(entry('Settings…')).toBeDefined()
  await act(async () => entry('Turn Off')?.click())
  expect(posted).toEqual([{ type: 'remote.set', on: false }])
  done()
})

test('no quick switch where the window cannot turn it on', () => {
  const { element, done } = draw(null, <RemoteSwitch />)
  expect(element.querySelector('button')).toBeNull()
  done()
})
