/**
 * The desktop's first run of remote access (TERM-150): once the window has its computer, signed
 * in and set up, one step asks, drawn as the product's stories are: one sentence, Turn On first and
 * Not Now beside it. Turned on, it shows the address a phone opens and its QR code, then Done.
 * Answered either way, a page flag keeps it from showing again; it never shows where the window
 * cannot turn remote access on, where it is on already, or before localixd answered the flags.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import { RemoteStep } from '../src/first-run/remote-step.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { RemoteModel } from '../src/machines/remote-access.tsx'
import { RemoteAccessProvider, useRemoteAccess } from '../src/machines/remote-access.tsx'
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

const OFF: RemoteModel = {
  on: false,
  link: 'offline',
  address: 'https://code.localix.ai',
  account: 'in',
  problem: null,
  signInPage: null,
}

/** The step as the window has it. */
function Step() {
  const access = useRemoteAccess()
  return access === null ? null : <RemoteStep remote={access} />
}

function draw(remote: RemoteModel) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const render = (now: RemoteModel) =>
    act(() =>
      root.render(
        <HostProvider value={host}>
          <RemoteAccessProvider value={now}>
            <Step />
          </RemoteAccessProvider>
        </HostProvider>,
      ),
    )
  render(remote)
  const body = () => element.textContent ?? ''
  const press = (words: string) =>
    act(() =>
      (Array.from(element.querySelectorAll('button')) as unknown as HTMLButtonElement[])
        .find((button) => button.textContent === words)
        ?.click(),
    )
  return { posted, body, press, render }
}

test('it turns on at one press, then shows the address and its code', () => {
  const step = draw(OFF)
  step.press('Turn On')
  expect(step.posted).toEqual([{ type: 'remote.set', on: true }])
  step.render({ ...OFF, on: true, link: 'connecting' })
  expect(step.body()).toContain('code.localix.ai')
  expect(step.body()).not.toContain('Turn On')
})

test('with no account it asks for the sign-in, and says why the last try failed', () => {
  const step = draw({ ...OFF, account: 'out', problem: 'The sign-in was closed.' })
  expect(step.body()).toContain('Sign In to Turn On')
  expect(step.body()).toContain('The sign-in was closed.')
})
