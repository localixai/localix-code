/**
 * The Localix Account at the foot of the chats as a person sees it and presses it: who is signed
 * in (their picture, else their initial, and the name that says anything), Sign In and Sign In
 * Again while out, Signing In… while a sign-in waits, and the intent each press sends.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { NO_ACCOUNT } from '@localix-code/contracts'
import type { Intent, LocalixAccountView } from '@localix-code/contracts'

import { AccountFoot, shownName } from '../src/home/account-foot.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { SlotsProvider } from '../src/slots.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    HTMLInputElement: page.HTMLInputElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(async () => {
  await page.happyDOM.close()
})

const PICTURE = 'data:image/png;base64,iVBORw0KGgo='

const SIGNED_IN: LocalixAccountView = {
  ...NO_ACCOUNT,
  state: 'signedIn',
  email: 'ana@example.com',
  name: 'Ana',
  login: 'ana',
  picture: PICTURE,
  issuer: 'https://platform.localix.ai',
}

/** The foot drawn for `account`, what it posts, and a way to take it down. */
async function drawn(account: LocalixAccountView, ownAccount = false) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  await act(async () =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ ownAccount }}>
          <AccountFoot account={account} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  const button = element.querySelector('button.lx-acct') as unknown as HTMLButtonElement
  const done = async () => {
    await act(async () => root.unmount())
    element.remove()
  }
  return { element, button, posted, done }
}

/** The open menu's entry whose words are `label`. */
function entry(label: string): HTMLElement {
  const found = [...page.document.querySelectorAll('[role="menuitem"]')].find((one) =>
    one.textContent?.includes(label),
  )
  if (!found) throw new Error(`no entry ${label}`)
  return found as unknown as HTMLElement
}

test('an account is named by its name, else its login, else its email', () => {
  expect(shownName(SIGNED_IN)).toBe('Ana')
  expect(shownName({ ...SIGNED_IN, name: '  ' })).toBe('ana')
  expect(shownName({ ...SIGNED_IN, name: null, login: null })).toBe('ana@example.com')
  expect(shownName(NO_ACCOUNT)).toBeNull()
})

test('signed in, the row shows the picture kept and the name', async () => {
  const { element, button, done } = await drawn(SIGNED_IN)
  expect(element.querySelector('img.lx-acct-pic')?.getAttribute('src')).toBe(PICTURE)
  expect(button.textContent).toContain('Ana')
  expect(button.getAttribute('aria-haspopup')).toBe('menu')
  await done()
})

test('without a picture the row shows the name’s initial', async () => {
  const { element, done } = await drawn({ ...SIGNED_IN, picture: null })
  expect(element.querySelector('img')).toBeNull()
  expect(element.querySelector('.lx-acct-initial')?.textContent).toBe('A')
  await done()
})

test('the menu says whose it is, and Sign Out signs out', async () => {
  const { button, posted, done } = await drawn(SIGNED_IN)
  await act(async () => button.click())
  expect(page.document.body.textContent).toContain('ana@example.com')
  expect(entry('Manage Account…')).toBeDefined()
  await act(async () => entry('Sign Out').click())
  expect(posted).toEqual([{ type: 'account.signout' }])
  await done()
})

test('signed out, one press begins the sign-in in the browser', async () => {
  const { button, posted, done } = await drawn(NO_ACCOUNT)
  expect(button.textContent).toBe('Sign In')
  expect(button.getAttribute('aria-haspopup')).toBeNull()
  await act(async () => button.click())
  expect(posted).toEqual([{ type: 'account.signin', how: 'browser' }])
  await done()
})

test('an account that needs a login asks to sign in again', async () => {
  const { button, done } = await drawn({ ...NO_ACCOUNT, state: 'needsLogin' })
  expect(button.textContent).toBe('Sign In Again')
  await done()
})

test('while a sign-in waits, its menu cancels it', async () => {
  const { button, posted, done } = await drawn({
    ...NO_ACCOUNT,
    state: 'signingIn',
    attempt: { id: 'a', url: 'https://platform.localix.ai/device', userCode: null },
  })
  expect(button.textContent).toContain('Signing In…')
  await act(async () => button.click())
  expect(entry('Open Sign-In Page')).toBeDefined()
  await act(async () => entry('Cancel Sign-In').click())
  expect(posted).toEqual([{ type: 'account.signin.cancel' }])
  await done()
})

test('a host that shows the account in a place of its own gets no second one under the chats', async () => {
  const { element, done } = await drawn(SIGNED_IN, true)
  expect(element.querySelector('.lx-acct-foot')).toBeNull()
  expect(element.textContent).toBe('')
  await done()
})
