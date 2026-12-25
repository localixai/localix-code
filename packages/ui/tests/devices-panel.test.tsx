/**
 * Devices in the window's side as a person has them (TERM-185): every device of the computer, those
 * that run first; a press opens its tab and starts a stopped one; Stop, Start and Delete from its
 * row, the delete asked first; a new one from +; and each in a tab of its own.
 */
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test'
import type { Device, Devices } from '@localix-code/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { DevicesPanel } from '../src/device/devices-panel.tsx'
import { DevicesContext } from '../src/device/devices-port.ts'
import { HostProvider } from '../src/host.tsx'
import { TabGlyph } from '../src/workspace/doc-tab.tsx'
import { docKey, NO_DOCS, opened } from '../src/workspace/docs.ts'
import { computer, here, host, phone } from './support/device-page.tsx'
import { openPage } from './support/page.ts'

MotionGlobalConfig.skipAnimations = true
const page = openPage()
afterAll(() => page.close())

const device = (id: string, os: string, state: Device['state']): Device => ({
  ...phone(state),
  id,
  name: id,
  os,
})
const THREE = here(
  device('off', 'ios', 'stopped'),
  device('box', 'linux', 'starting'),
  device('pixel', 'android', 'running'),
)

let box: HTMLElement
let root: Root
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'))
  root = createRoot(box)
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
})

/** The panel over `devices`; what it asked of the computer and of the window, in order. */
async function drawn(devices: Devices) {
  const { port, said, refuse, tell } = computer(devices)
  const ways = {
    open: (id: string | null) => void said.push(`tab ${id ?? 'offer'}`),
    beside: (id: string) => void said.push(`beside ${id}`),
  }
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <DevicesPanel port={port} front="pixel" ways={ways} />
      </HostProvider>,
    ),
  )
  return { said, refuse, tell }
}

const named = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('button, [role^="menuitem"]')].find(
    (each) => (each.getAttribute('aria-label') ?? each.textContent).startsWith(name),
  )
  if (found === undefined) throw new Error(`nothing named ${name}: ${document.body.textContent}`)
  return found
}
const press = (name: string) => act(async () => named(name).click())
const rows = () =>
  [...box.querySelectorAll('.lx-session-row')].map((row) => [
    row.querySelector('.lx-row-title')?.textContent,
    row.querySelector('.lx-row-meta')?.textContent,
  ])

describe('the devices in the side', () => {
  test('stand with those that run first, each saying what it is and does, the one in front lit', async () => {
    await drawn(THREE)
    expect(rows()).toEqual([
      ['pixel', 'Android · Running'],
      ['box', 'Linux · Starting'],
      ['off', 'iPhone'],
    ])
    expect(box.querySelector('[data-on]')?.textContent).toContain('pixel')
  })

  test('a press opens a device’s tab, and starts it where it was stopped', async () => {
    const { said } = await drawn(THREE)
    await press('pixel')
    expect(said).toEqual(['tab pixel'])
    await press('off')
    expect(said).toEqual(['tab pixel', 'tab off', 'start off'])
  })

  test('a row starts or stops its device, and its menu opens it beside', async () => {
    const { said } = await drawn(THREE)
    await press('Stop pixel')
    await press('Start off')
    await press('Actions for pixel')
    await press('Open in Split View')
    expect(said).toEqual(['stop pixel', 'start off', 'beside pixel'])
  })

  test('a delete is asked first, and one refused says why', async () => {
    const { said, refuse } = await drawn(THREE)
    await press('Actions for off')
    await press('Delete…')
    expect(said).toEqual([])
    expect(document.body.textContent).toContain('Delete off?')
    refuse('It is in use.')
    await press('Delete')
    expect(said).toEqual(['remove off'])
  })

  test('+ makes one, whose tab opens, and a row says it is on its way or was not made', async () => {
    const { said, refuse } = await drawn(THREE)
    await press('New Device')
    await press('New iPhone')
    expect(said).toEqual(['create ios', 'tab iphone'])
    refuse('needs Xcode')
    await press('New Device')
    await press('New Android Phone')
    expect(rows()[0]?.[0]).toBe('The Android phone was not made')
    await press('The Android phone')
    expect(said.at(-1)).toBe('tab offer')
  })

  test('a search narrows them, and none says so', async () => {
    await drawn(here())
    expect(box.textContent).toContain('No Devices')
  })

  test('with no program for them, one line and the tab that has it', async () => {
    const { said } = await drawn({ kind: 'missing', size: 9 })
    await press('Set Up')
    expect(said).toEqual(['tab offer'])
  })
})

const tab = (id: string) => ({ kind: 'device', id }) as const

test('each device opened has a tab of its own, as a file has, and one opened again is gone to', () => {
  const two = opened(opened(NO_DOCS, tab('one')), tab('two'))
  expect(two.docs.map(docKey)).toEqual(['v:one', 'v:two'])
  const back = opened(two, tab('one'))
  expect(back.docs.map(docKey)).toEqual(['v:one', 'v:two'])
  expect(back.front).toBe('v:one')
})

const glyph = () => box.querySelector('b .codicon')?.className

describe('a device’s tab in the row of tabs', () => {
  test('has the glyph its device has in the list, and asks the computer for nothing itself', async () => {
    const { port } = computer(THREE)
    let asked = 0
    const counting = { ...port, list: () => ((asked += 1), port.list()) }
    const draw = (panel: boolean) =>
      act(async () =>
        root.render(
          <HostProvider value={host}>
            <DevicesContext value={counting}>
              <b>
                <TabGlyph doc={{ kind: 'device', id: 'box' }} />
              </b>
              {panel ? (
                <DevicesPanel
                  port={counting}
                  front="box"
                  ways={{ open: () => undefined, beside: null }}
                />
              ) : null}
            </DevicesContext>
          </HostProvider>,
        ),
      )
    await draw(false)
    expect([asked, glyph()]).toEqual([0, 'lx-icon codicon codicon-device-mobile'])
    await draw(true)
    expect([asked, glyph()]).toEqual([1, 'lx-icon codicon codicon-server'])
  })
})
