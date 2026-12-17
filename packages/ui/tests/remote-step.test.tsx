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

import type { Intent, PageFlags } from '@localix-code/contracts'

import { RemoteStep } from '../src/first-run/remote-step.tsx'
import { FlagsProvider } from '../src/flags.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { RemoteModel } from '../src/machines/remote-access.tsx'
import { RemoteAccessProvider } from '../src/machines/remote-access.tsx'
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

const OFF: RemoteModel = {
  on: false,
  link: 'offline',
  phone: false,
  address: 'https://code.localix.ai',
  account: 'in',
  signInPage: null,
}
const ASKED = 'remote-access.asked'

function draw(remote: RemoteModel | null, flags: PageFlags | null = {}) {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const render = (now: RemoteModel | null) =>
    act(() =>
      root.render(
        <HostProvider value={host}>
          <SlotsProvider value={{}}>
            <FlagsProvider value={flags}>
              <RemoteAccessProvider value={now}>
                <RemoteStep />
              </RemoteAccessProvider>
            </FlagsProvider>
          </SlotsProvider>
        </HostProvider>,
      ),
    )
  render(remote)
  const body = () => page.document.body.textContent ?? ''
  const press = (words: string) =>
    act(() =>
      (Array.from(page.document.body.querySelectorAll('button')) as unknown as HTMLButtonElement[])
        .find((button) => button.textContent === words)
        ?.click(),
    )
  const done = () => {
    act(() => root.unmount())
    element.remove()
  }
  return { posted, body, press, render, done }
}

test('it asks once: Turn On, then the address and its code, then Done', () => {
  const step = draw(OFF)
  expect(step.body()).toContain('Remote Access')
  expect(step.body()).toContain('Not Now')
  step.press('Turn On')
  expect(step.posted).toEqual([
    { type: 'remote.set', on: true },
    { type: 'flag', name: ASKED, on: true },
  ])
  step.render({ ...OFF, on: true, link: 'connecting' })
  expect(page.document.body.querySelector('.lx-address-code')?.textContent).toContain(
    'code.localix.ai',
  )
  step.press('Done')
  expect(step.body()).not.toContain('code.localix.ai')
  step.done()
})

test('Not Now keeps it shut, and it does not ask again', () => {
  const step = draw(OFF)
  step.press('Not Now')
  expect(step.posted).toEqual([{ type: 'flag', name: ASKED, on: true }])
  expect(step.body()).not.toContain('Not Now')
  step.done()
  const again = draw(OFF, { [ASKED]: true })
  expect(again.body()).not.toContain('Not Now')
  again.done()
})

test('no step where it cannot be turned on here, where it is on, or before the flags are known', () => {
  for (const [remote, flags] of [
    [null, {}],
    [{ ...OFF, on: true, link: 'connected' }, {}],
    [{ ...OFF, phone: true }, {}],
    [OFF, null],
  ] as const) {
    const step = draw(remote, flags)
    expect(step.body()).not.toContain('Not Now')
    step.done()
  }
})
