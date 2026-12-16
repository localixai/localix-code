/**
 * A device asking to join, asked over the screen: Deny refuses it, while Escape or the dialog's
 * close only puts the question away (nothing is sent, the request stays waiting) until the
 * Event Center's row shows it again; a request that becomes ready asks afresh. Where the machine
 * gives a new device its role with the approval, the dialog asks what it may do here: Work unless
 * the person chooses less or more.
 */
import type { Intent, LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { JoinAsks } from '../src/home/account-section.tsx'
import { reviewJoins } from '../src/home/join-hold.ts'
import { HostProvider, type UiHost } from '../src/host.tsx'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
afterAll(() => page.happyDOM.close())

const account = (ready: boolean, roles = false): LocalixAccountView => ({
  ...NO_ACCOUNT,
  state: 'signedIn',
  roles,
  requests: [{ rid: 'r1', name: 'Chrome on a Mac', platform: 'browser', ready }],
})

async function render() {
  page.document.body.innerHTML = ''
  const host = page.document.createElement('div')
  page.document.body.append(host)
  const root = createRoot(host as unknown as HTMLElement)
  const posted: Intent[] = []
  const ui = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const draw = (view: LocalixAccountView) =>
    act(async () =>
      root.render(
        <HostProvider value={ui}>
          <JoinAsks account={view} machine="okak’s MacBook Pro" />
        </HostProvider>,
      ),
    )
  const end = async () => {
    await act(async () => root.unmount())
    reviewJoins()
  }
  return { draw, posted, end }
}

const text = () => page.document.body.textContent ?? ''
const button = (name: string) =>
  [...page.document.querySelectorAll('button')].find(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  )

test('the dialog’s close puts the question away and refuses nothing', async () => {
  const flow = await render()
  await flow.draw(account(false))
  expect(text()).toContain('Allow Chrome on a Mac?')
  await act(async () => button('Close')?.click())
  expect(text()).not.toContain('Allow Chrome on a Mac?')
  expect(flow.posted).toEqual([])
  // The Event Center's row for it shows the question again.
  await act(async () => reviewJoins())
  expect(text()).toContain('Allow Chrome on a Mac?')
  await flow.end()
})

test('a request put away asks afresh once its code is there to type', async () => {
  const flow = await render()
  await flow.draw(account(false))
  await act(async () => button('Close')?.click())
  expect(text()).not.toContain('Allow Chrome on a Mac?')
  await flow.draw(account(true))
  expect(text()).toContain('Type the code shown on Chrome on a Mac.')
  await flow.end()
})

test('Deny alone refuses the device', async () => {
  const flow = await render()
  await flow.draw(account(true))
  await act(async () => button('Deny')?.click())
  expect(flow.posted).toEqual([{ type: 'device.deny', rid: 'r1' }])
  await flow.end()
})

const chosen = () =>
  page.document.querySelector('[role="radio"][aria-checked="true"]')?.textContent ?? null
const typeCode = () =>
  act(async () =>
    typeInto(page.document.querySelector('input') as unknown as HTMLInputElement, '048213'),
  )

test('a machine that gives no role with the approval asks for the code alone', async () => {
  const flow = await render()
  await flow.draw(account(true))
  expect(chosen()).toBeNull()
  await typeCode()
  await act(async () => button('Allow')?.click())
  expect(flow.posted).toEqual([{ type: 'device.approve', rid: 'r1', code: '048213', role: null }])
  await flow.end()
})

test('the new device is given what it may do on this machine: Work unless chosen otherwise', async () => {
  const flow = await render()
  await flow.draw(account(true, true))
  expect(text()).toContain('On okak’s MacBook Pro')
  expect(chosen()).toBe('Work')
  expect(text()).toContain('A terminal asks you first.')
  await typeCode()
  await act(async () => button('Allow')?.click())
  expect(flow.posted).toEqual([{ type: 'device.approve', rid: 'r1', code: '048213', role: 'work' }])
  await flow.end()
})

test('the role the person chooses goes with the approval', async () => {
  const flow = await render()
  await flow.draw(account(true, true))
  await act(async () => button('Manage')?.click())
  expect(text()).toContain('this machine’s devices, account and updates')
  await typeCode()
  await act(async () => button('Allow')?.click())
  expect(flow.posted).toEqual([
    { type: 'device.approve', rid: 'r1', code: '048213', role: 'owner' },
  ])
  await flow.end()
})

test('until the new device shows its code there is no role to choose yet', async () => {
  const flow = await render()
  await flow.draw(account(false, true))
  expect(chosen()).toBeNull()
  await flow.end()
})
