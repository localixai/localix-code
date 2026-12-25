/**
 * A device's tab in a test's page (TERM-183): a computer whose devices the test tells and whose
 * screens write down what they are asked, the tab drawn over it, and its rows and buttons by the
 * names a person reads.
 */
import type { Device, Devices, Intent, ScreenAct, ScreenState } from '@localix-code/contracts'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { DeviceDoc } from '../../src/device/device-doc.tsx'
import type { DevicesPort, LiveScreen } from '../../src/device/devices-port.ts'
import { DevicesContext } from '../../src/device/devices-port.ts'
import { OlderService } from '../../src/device/older-service.tsx'
import { HostProvider } from '../../src/host.tsx'
import { createPageStore } from '../../src/page/store.ts'

export const phone = (state: Device['state']): Device => ({
  id: 'phone',
  name: 'phone',
  os: 'ios',
  state,
  image: null,
})
export const here = (...devices: readonly Device[]): Devices => ({ kind: 'here', devices })

/** A computer whose devices the test tells, and whose screens write down what they are asked. */
export function computer(first: Devices) {
  const said: string[] = []
  const acts: ScreenAct[] = []
  let devices = first
  const heard: { now?: (devices: Devices) => void } = {}
  let refusal: string | null = null
  const port: DevicesPort = {
    list: () => Promise.resolve(devices),
    start: (id) => {
      said.push(`start ${id}`)
      return Promise.resolve(refusal)
    },
    create: (os) => {
      said.push(`create ${os}`)
      return Promise.resolve(refusal === null ? { id: 'iphone' } : { why: refusal })
    },
    stop: (id) => {
      said.push(`stop ${id}`)
      return Promise.resolve(null)
    },
    remove: (id) => {
      said.push(`remove ${id}`)
      return Promise.resolve(refusal)
    },
    install: () => {
      said.push('install')
      return Promise.resolve(refusal)
    },
    watch: (listener) => {
      heard.now = listener
      return () => undefined
    },
    screen: (id) => {
      said.push(`open ${id}`)
      const now: ScreenState = {
        standing: { kind: 'live' },
        shape: { width: 1206, height: 2622, os: 'ios' },
      }
      const screen: LiveScreen = {
        canvas: document.createElement('canvas'),
        now: () => now,
        follow: () => () => undefined,
        show: () => undefined,
        hide: () => void said.push(`hide ${id}`),
        act: (one) => void acts.push(one),
        again: () => undefined,
        close: () => void said.push(`close ${id}`),
      }
      return screen
    },
  }
  return {
    port,
    said,
    acts,
    refuse: (why: string | null) => (refusal = why),
    tell: (next: Devices) => {
      devices = next
      heard.now?.(next)
    },
  }
}

/** What the page asked of its host, in order. */
export const posted: Intent[] = []
export const store = createPageStore({
  post: (intent) => void posted.push(intent),
  saved: null,
  save: () => undefined,
})
export const host = store.host

/** A place of the page for one tab, and what stands in it. */
export function devicePlace() {
  const box = document.body.appendChild(document.createElement('div'))
  const root = createRoot(box)
  const draw = (port: DevicesPort | null, id: string | null, choose = (_id: string) => {}) =>
    act(async () =>
      root.render(
        <HostProvider value={host}>
          <DevicesContext.Provider value={port}>
            <DeviceDoc id={id} choose={choose} older={<OlderService store={store} />} />
          </DevicesContext.Provider>
        </HostProvider>,
      ),
    )

  const button = (name: string): HTMLButtonElement => {
    const found = [...box.querySelectorAll('button')].find(
      (each) => (each.getAttribute('aria-label') ?? each.textContent) === name,
    )
    if (found === undefined) throw new Error(`no button ${name}: ${box.textContent}`)
    return found
  }

  /** The rows of the page, each as its name and what stands under it. */
  const rows = (): string[] =>
    [...box.querySelectorAll('.lx-begin-agent-text')].map((each) =>
      [...each.children].map((part) => part.textContent).join(', '),
    )
  const row = (name: string): HTMLButtonElement => {
    const found = [...box.querySelectorAll('.lx-begin-agent-name')].find(
      (each) => each.textContent === name,
    )
    const pressed = found?.closest('button')
    if (!pressed) throw new Error(`no row ${name}: ${box.textContent}`)
    return pressed
  }
  return { box, root, draw, button, rows, row }
}
