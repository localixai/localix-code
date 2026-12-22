/**
 * Remote access on a computer whose host runs it but whose Localix Account is not signed in
 * (TERM-150, found in VS Code's panel on a clean Mac: nothing said it existed). The one model says
 * it needs the account: Settings › This Computer shows the Remote Access switch off and out of
 * reach (`NeedsAccount`: shown, never hidden), what signing in gives and Sign In… (the account's own sign-in, never a second path), "Signing in…" while it runs (the
 * composer's agent options say Remote Access Is Off with Sign In to Turn On…:
 * `agent-options.test.tsx`); the turn's hint does not ask.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import type { AccountState, Intent, ViewState } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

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
            <RemoteAccessProvider value={remoteIn(stateOf(state).account, 'ready', undefined)}>
              {node}
            </RemoteAccessProvider>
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

/** Under a disabled fieldset, which a browser keeps from every press, key and focus (the test's
 *  document does not carry it down to `:disabled`). */
const outOfReach = (control: { readonly closest: (selector: string) => unknown } | null): boolean =>
  (control?.closest('fieldset') as { readonly disabled: boolean } | null)?.disabled === true

for (const state of ['signedOut', 'needsLogin'] as const)
  test(`This Computer, ${state}: Remote Access needs the account, and Sign In… signs in`, () => {
    const { element, posted, done } = draw(state, <ThisComputerSection />)
    const section = element.querySelector('[data-section="this-computer"]')
    expect(section?.hasAttribute('hidden')).toBe(false)
    expect(element.textContent).toContain('Remote Access')
    expect(element.textContent).toContain(
      'Sign in to your Localix Account to use this computer’s agents from your phone or another browser.',
    )
    // The switch is still there, off and out of reach: what needs the account is shown, not hidden.
    const toggle = element.querySelector('[role="switch"]')
    expect(toggle?.getAttribute('aria-checked')).toBe('false')
    expect(outOfReach(toggle)).toBe(true)
    act(() => button(element, 'Sign In…')?.click())
    expect(posted).toEqual([{ type: 'account.signin', how: 'browser' }])
    done()
  })

test('This Computer while signing in says so, and offers nothing to press', () => {
  const { element, done } = draw('signingIn', <ThisComputerSection />)
  expect(element.textContent).toContain('Signing in…')
  expect(button(element, 'Sign In…')).toBeUndefined()
  expect(outOfReach(element.querySelector('[role="switch"]'))).toBe(true)
  done()
})

test('the turn’s hint does not ask while the account is signed out', () => {
  const { element, done } = draw('signedOut', <RemoteHint />)
  expect(element.textContent).toBe('')
  done()
})
