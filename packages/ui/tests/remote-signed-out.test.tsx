/**
 * Remote access on a computer whose host runs it but whose Localix Account is not signed in
 * (TERM-150, found in VS Code's panel on a clean Mac: nothing said it existed). The one model says
 * it needs the account: Settings › This Computer has the row Remote Access, what signing in gives
 * and Sign In… (the account's own sign-in, never a second path), "Signing in…" while it runs; the
 * composer's globe is there, quiet, its menu Remote Access Is Off with Sign In to Turn On… and
 * Settings…; the turn's hint does not ask (the globe is enough).
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import type { AccountState, Intent, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { RemoteSwitch } from '../src/composer/remote-switch.tsx'
import { FlagsProvider } from '../src/flags.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { RemoteAccessProvider, remoteIn } from '../src/machines/remote-access.tsx'
import { ThisComputerSection } from '../src/machines/this-computer-section.tsx'
import { RemoteHint } from '../src/session/remote-hint.tsx'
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

/** The host's own computer, its engine saying remote access is off, the account in `state`. */
function stateOf(state: AccountState): ViewState {
  return {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    account: { ...EMPTY_STATE.account, state, remote: { on: false, link: 'offline' } },
  }
}

function draw(state: AccountState, node: ReactNode) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{}}>
          <FlagsProvider value={{}}>
            <RemoteAccessProvider value={remoteIn(stateOf(state), {})}>{node}</RemoteAccessProvider>
          </FlagsProvider>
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

const button = (
  root: { readonly querySelectorAll: (q: string) => ArrayLike<unknown> },
  words: string,
) =>
  (Array.from(root.querySelectorAll('button')) as HTMLButtonElement[]).find(
    (one) => one.textContent?.trim() === words,
  )

const entries = () =>
  Array.from(page.document.querySelectorAll('[role="menuitem"]')).map((one) =>
    one.textContent?.trim(),
  )

for (const state of ['signedOut', 'needsLogin'] as const)
  test(`This Computer, ${state}: Remote Access needs the account, and Sign In… signs in`, () => {
    const { element, posted, done } = draw(state, <ThisComputerSection />)
    const section = element.querySelector('[data-section="this-computer"]')
    expect(section?.hasAttribute('hidden')).toBe(false)
    expect(element.textContent).toContain('Remote Access')
    expect(element.textContent).toContain(
      'Sign in to your Localix Account to use this computer’s agents from your phone or another browser.',
    )
    expect(element.querySelector('[role="switch"]')).toBeNull()
    act(() => button(element, 'Sign In…')?.click())
    expect(posted).toEqual([{ type: 'account.signin', how: 'browser' }])
    done()
  })

test('This Computer while signing in says so, and offers nothing to press', () => {
  const { element, done } = draw('signingIn', <ThisComputerSection />)
  expect(element.textContent).toContain('Signing in…')
  expect(button(element, 'Sign In…')).toBeUndefined()
  expect(element.querySelector('[role="switch"]')).toBeNull()
  done()
})

test('the globe, signed out: quiet, Remote Access Is Off, Sign In to Turn On… and Settings…', async () => {
  const { element, posted, done } = draw('signedOut', <RemoteSwitch />)
  const globe = element.querySelector('button') as unknown as HTMLButtonElement
  expect(globe.getAttribute('aria-label')).toBe('Remote Access Is Off')
  expect(globe.dataset['lit']).toBeUndefined()
  await act(async () => globe.click())
  expect(page.document.body.textContent).toContain('Remote Access Is Off')
  expect(entries()).toEqual(['Sign In to Turn On…', 'Settings…'])
  const signIn = Array.from(page.document.querySelectorAll('[role="menuitem"]')).find(
    (one) => one.textContent?.trim() === 'Sign In to Turn On…',
  ) as unknown as HTMLElement
  await act(async () => signIn.click())
  expect(posted).toEqual([{ type: 'account.signin', how: 'browser' }])
  done()
})

test('the turn’s hint does not ask while the account is signed out', () => {
  const { element, done } = draw('signedOut', <RemoteHint />)
  expect(element.textContent).toBe('')
  done()
})
