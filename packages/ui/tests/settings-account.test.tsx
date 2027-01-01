/**
 * Settings' Localix Account where the page signs in itself (the web's own account): Sign In while
 * out, the machine's own account row left out so it is never shown twice; signed in, who it is
 * and Sign Out, a code to approve said while it waits; an account that does not answer says so
 * quietly, with Try Again.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, LocalixAccountView, ViewState } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { askSettings } from '../src/workspace/settings-at.ts'
import { SettingsPage } from '../src/home/settings-page.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { MachinesSlot } from '../src/machines/machine-list.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

/** The page's own Localix Account (a browser signed in itself), as the host gives it. */
const OWN = (account: Partial<LocalixAccountView>): ViewState => ({
  ...EMPTY_STATE,
  account: { ...NO_ACCOUNT, ...account },
})

function draw(state: ViewState) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  askSettings('account')
  const machines: MachinesSlot = { list: [], current: 'none', pick: () => undefined, account: true }
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ machines }}>
          <SettingsPage state={state} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { posted, element, done: () => act(() => root.unmount()) }
}

const press = (element: { querySelectorAll: (q: string) => ArrayLike<unknown> }, name: string) =>
  act(() =>
    (Array.from(element.querySelectorAll('button')) as HTMLButtonElement[])
      .find((button) => button.textContent === name)
      ?.click(),
  )

test('signed out: Sign In, and the computer’s own account row is not shown twice', () => {
  const { element, posted, done } = draw(OWN({ state: 'signedOut' }))
  expect(element.querySelector('.lx-prefs-title')?.textContent).toBe('Localix Account')
  expect(element.textContent).toContain('Sign in to see your account’s machines here.')
  press(element, 'Sign In')
  expect(posted).toContainEqual({ type: 'account.signin', how: 'browser' })
  expect(element.textContent).not.toContain('Signed out')
  done()
})

test('signed in, the row names who and signs out; a code to approve is said while it waits', () => {
  const signedIn = draw(OWN({ state: 'signedIn', name: 'Ana', email: 'ana@example.com' }))
  expect(signedIn.element.textContent).toContain('Ana')
  expect(signedIn.element.textContent).toContain('ana@example.com')
  press(signedIn.element, 'Sign Out')
  expect(signedIn.posted).toContainEqual({ type: 'account.signout' })
  signedIn.done()
  const joining = draw(OWN({ state: 'signedIn', name: 'Ana', joining: { code: '482 913' } }))
  expect(joining.element.textContent).toContain(
    'Allow it on one of your computers when it shows 482 913.',
  )
  joining.done()
})

test('an account that does not answer says so quietly, with Try Again', () => {
  const { element, posted, done } = draw(
    OWN({
      state: 'signedIn',
      name: 'Ana',
      problem: 'Localix Account does not answer. Try again in a moment.',
    }),
  )
  expect(element.textContent).toContain('Localix Account does not answer. Try again in a moment.')
  press(element, 'Try Again')
  expect(posted).toContainEqual({ type: 'account.signin', how: 'browser' })
  done()
})
