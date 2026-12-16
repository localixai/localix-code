/**
 * The window's own Localix Account in Settings, where the host signs in itself (a browser): who
 * is signed in at the top (the picture, else the initials, the name and the address), then this
 * device's place in the account in words (in it, waiting for approval with its code, or not let
 * in and why, with the way to ask again), then the account's own page and Sign Out. Signed out,
 * one row offers Sign In.
 */
import type { Intent, LocalixAccountView } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { HostProvider, type UiHost } from '../src/host.tsx'
import { OwnAccount } from '../src/machines/own-account.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, {
  getComputedStyle: page.getComputedStyle.bind(page),
  requestAnimationFrame: page.requestAnimationFrame.bind(page),
  cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
})
afterAll(() => page.happyDOM.close())

const IN: LocalixAccountView = {
  ...NO_ACCOUNT,
  state: 'signedIn',
  name: 'Ana Lima',
  email: 'ana@example.com',
  issuer: 'https://id.localix.ai',
}

async function draw(account: LocalixAccountView) {
  page.document.body.innerHTML = ''
  const node = page.document.createElement('div')
  page.document.body.append(node)
  const root = createRoot(node as unknown as HTMLElement)
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const machines = { list: [], current: '', pick: () => undefined, self: 'This browser' }
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ machines }}>
          <OwnAccount account={account} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { posted, end: () => act(async () => root.unmount()) }
}

const text = () => page.document.body.textContent ?? ''
const button = (words: string) =>
  [...page.document.querySelectorAll('button')].find((each) => each.textContent === words)
/** The row whose first words are `name`. */
const row = (name: string) =>
  [...page.document.querySelectorAll('.lx-settings-row')].find((each) =>
    each.textContent?.startsWith(name),
  )

test('signed in, the person stands at the top: initials where there is no picture', async () => {
  const shown = await draw(IN)
  const who = page.document.querySelector('.lx-profile')
  expect(who?.textContent).toBe('ALAna Limaana@example.com')
  await shown.end()
  const pictured = await draw({ ...IN, picture: 'data:image/png;base64,AAAA' })
  expect(page.document.querySelector('.lx-profile img')?.getAttribute('src')).toBe(
    'data:image/png;base64,AAAA',
  )
  await pictured.end()
})

test('this device says where it stands in the account', async () => {
  const shown = await draw(IN)
  expect(row('This browser')?.textContent).toContain('In your account')
  await shown.end()
})

test('a device waiting to be let in says so, with the code once there is one', async () => {
  const waiting = await draw({ ...IN, joining: { code: null } })
  expect(row('This browser')?.textContent).toContain('Waiting for approval')
  expect(text()).toContain('Open Localix Code on a machine of your account to allow it.')
  await waiting.end()
  const coded = await draw({ ...IN, joining: { code: '048 213' } })
  expect(text()).toContain('Allow it on a machine of your account when it shows 048 213.')
  await coded.end()
})

test('a device not let in says why, and asks again', async () => {
  const shown = await draw({ ...IN, standing: 'outside', problem: 'The codes did not match.' })
  expect(row('This browser')?.textContent).toContain('Not allowed')
  expect(text()).toContain('The codes did not match.')
  await act(async () => button('Ask Again')?.click())
  expect(shown.posted).toEqual([{ type: 'account.signin', how: 'browser' }])
  await shown.end()
})

test('an account that does not answer says so, and nothing of this device', async () => {
  const shown = await draw({ ...IN, problem: 'Localix Account does not answer.' })
  expect(row('This browser')?.textContent).toContain('Localix Account does not answer.')
  expect(row('This browser')?.textContent).not.toContain('Not allowed')
  await act(async () => button('Try Again')?.click())
  expect(shown.posted).toEqual([{ type: 'account.signin', how: 'browser' }])
  await shown.end()
})

test('the account’s own page and Sign Out stand under it', async () => {
  const shown = await draw(IN)
  const manage = [...page.document.querySelectorAll('a')].find((each) =>
    each.textContent?.includes('Manage'),
  )
  expect(manage?.getAttribute('href')).toBe('https://id.localix.ai')
  await act(async () => button('Sign Out')?.click())
  expect(shown.posted).toEqual([{ type: 'account.signout' }])
  await shown.end()
})

test('signed out, one row offers Sign In; nothing is drawn before the host has said', async () => {
  const out = await draw({ ...NO_ACCOUNT, state: 'signedOut' })
  await act(async () => button('Sign In')?.click())
  expect(out.posted).toEqual([{ type: 'account.signin', how: 'browser' }])
  await out.end()
  const unread = await draw(NO_ACCOUNT)
  expect(text()).toBe('')
  await unread.end()
})
