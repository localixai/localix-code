/**
 * A machine's devices and what each may do on it, as a person sees them: every device on one row
 * with its role in words (one not let in on this computer yet says so, a revoked one too), the
 * machine's own and this device marked; a device's page gives its role and its terminal's rule,
 * each with a line of what it means, and removes it only after the ui's dialog is answered. A
 * device that manages the machine is asked before it gives that up for itself.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { DeviceAccess } from '../src/machines/device-access.tsx'
import type { DeviceRow } from '@localix-code/contracts'

import type { DeviceAct } from '../src/machines/device-roles.ts'
import { confirm } from './support/dialog.ts'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
afterAll(() => page.happyDOM.close())

const NOW = Date.parse('2026-12-16T12:00:00Z')

const device = (id: string, name: string, more: Partial<DeviceRow> = {}): DeviceRow => ({
  id,
  name,
  profile: 'work',
  shell: 'ask',
  here: false,
  manages: false,
  created: '2026-12-01T09:00:00Z',
  lastSeen: '2026-12-16T10:00:00Z',
  fingerprint: '4F2A-91C3',
  ...more,
})

const DEVICES: readonly DeviceRow[] = [
  device('local', 'okak’s MacBook Pro', { profile: 'owner', manages: true, fingerprint: null }),
  device('chrome', 'Chrome on a Mac', {
    here: true,
    profile: 'owner',
    manages: true,
    shell: 'allow',
  }),
  device('iphone', 'Ana’s iPhone'),
  device('pixel', 'Pixel 9', { profile: null, lastSeen: null }),
  device('old', 'Old Laptop', { profile: 'revoked' }),
  device('ci', 'Build Server', { profile: 'reviewer' }),
]

async function draw(devices: readonly DeviceRow[] = DEVICES) {
  page.document.body.innerHTML = ''
  const node = page.document.createElement('div')
  page.document.body.append(node)
  const root = createRoot(node as unknown as HTMLElement)
  const acts: DeviceAct[] = []
  await act(async () =>
    root.render(
      <DeviceAccess
        machine="okak’s MacBook Pro"
        self="This browser"
        read
        devices={devices}
        now={NOW}
        act={(each) => acts.push(each)}
      />,
    ),
  )
  return { acts, end: () => act(async () => root.unmount()) }
}

const text = () => page.document.body.textContent ?? ''
const buttons = () => [...page.document.querySelectorAll('button')]
const press = (words: string) =>
  act(async () => {
    const button = buttons().find(
      (each) => each.textContent === words || each.getAttribute('aria-label') === words,
    )
    if (!button) throw new Error(`no button ${words}`)
    button.click()
  })
/** A device's row, by the device's name. */
const row = (name: string) =>
  [...page.document.querySelectorAll('.lx-setting')].find((each) =>
    each.textContent?.startsWith(name),
  )
/** Opens a device's page by pressing its row. */
const open = (name: string) =>
  act(async () => (row(name) as unknown as HTMLElement | undefined)?.click())
const chosen = (group: string) =>
  page.document.querySelector(`[role="radiogroup"][aria-label="${group}"] [aria-checked="true"]`)
    ?.textContent ?? null

test('every device is one row that says its role in words', async () => {
  const shown = await draw()
  expect(row('Chrome on a Mac')?.textContent).toContain('This browser')
  expect(row('Chrome on a Mac')?.textContent).toContain('Manage')
  expect(row('Ana’s iPhone')?.textContent).toContain('Work')
  expect(row('Ana’s iPhone')?.textContent).toContain('seen 2 h ago')
  expect(row('Pixel 9')?.textContent).toContain('Not allowed yet')
  expect(row('Old Laptop')?.textContent).toContain('Removed')
  // A profile of the person's own file is said as the file names it.
  expect(row('Build Server')?.textContent).toContain('reviewer')
  await shown.end()
})

test('the computer’s own device only says what it is: nothing opens from it', async () => {
  const shown = await draw()
  const own = row('okak’s MacBook Pro')
  expect(own?.tagName).not.toBe('BUTTON')
  expect(own?.textContent).toContain('The person at this computer')
  await shown.end()
})

test('a device’s page gives its role, with a line of what the role means', async () => {
  const shown = await draw()
  await open('Ana’s iPhone')
  expect(chosen('On okak’s MacBook Pro')).toBe('Work')
  await press('View')
  expect(shown.acts).toEqual([{ type: 'role', device: 'iphone', role: 'viewer', self: false }])
  await shown.end()
})

test('a device not let in yet has no role chosen, and choosing one lets it in', async () => {
  const shown = await draw()
  await open('Pixel 9')
  expect(chosen('On okak’s MacBook Pro')).toBeNull()
  expect(text()).toContain('Not allowed on this computer yet.')
  await press('Work')
  expect(shown.acts).toEqual([{ type: 'role', device: 'pixel', role: 'work', self: false }])
  await shown.end()
})

test('the terminal’s rule is chosen beside the role, but not for a device that only views', async () => {
  const shown = await draw()
  await open('Ana’s iPhone')
  expect(chosen('Terminal')).toBe('Ask')
  await press('Always')
  expect(shown.acts).toEqual([{ type: 'shell', device: 'iphone', rule: 'allow' }])
  await shown.end()
  const viewer = await draw([device('tv', 'Wall Display', { profile: 'viewer' })])
  await open('Wall Display')
  expect(page.document.querySelector('[role="radiogroup"][aria-label="Terminal"]')).toBeNull()
  await viewer.end()
})

test('removing a device is asked first, and only Remove does it', async () => {
  const shown = await draw()
  await open('Ana’s iPhone')
  await press('Remove from This Computer')
  expect(shown.acts).toEqual([])
  expect(text()).toContain('Remove Ana’s iPhone from okak’s MacBook Pro?')
  await act(async () => confirm('Remove'))
  expect(shown.acts).toEqual([{ type: 'remove', device: 'iphone' }])
  await shown.end()
})

test('this device is asked before it gives up managing the machine, and cannot remove itself', async () => {
  const shown = await draw()
  await open('Chrome on a Mac')
  expect(buttons().some((each) => each.textContent === 'Remove from This Computer')).toBe(false)
  await press('Work')
  expect(shown.acts).toEqual([])
  expect(text()).toContain('Stop Managing okak’s MacBook Pro from This Device?')
  await act(async () => confirm('Stop Managing'))
  expect(shown.acts).toEqual([{ type: 'role', device: 'chrome', role: 'work', self: true }])
  await shown.end()
})

test('until the computer’s list is read, its rows wait at their places as skeletons', async () => {
  page.document.body.innerHTML = ''
  const node = page.document.createElement('div')
  page.document.body.append(node)
  const root = createRoot(node as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <DeviceAccess
        machine="m"
        self="This browser"
        read={false}
        devices={[]}
        now={NOW}
        act={() => undefined}
      />,
    ),
  )
  // No sentence while the list is read: its rows' places, as skeletons.
  expect(text()).not.toContain('Reading')
  expect(document.querySelectorAll('.lx-settings-item-row .lx-skeleton').length).toBeGreaterThan(0)
  await act(async () => root.unmount())
})

test('two devices of one name are told apart by the start of their ids', async () => {
  const shown = await draw([
    device('web-aaaa0000', 'Localix Code', { here: true }),
    device('web-bbbb1111', 'Localix Code'),
  ])
  const rows = [...page.document.querySelectorAll('.lx-setting')].map((each) => each.textContent)
  expect(rows[0]).toContain('This browser')
  expect(rows[1]).toContain('web-bbbb')
  await shown.end()
})
