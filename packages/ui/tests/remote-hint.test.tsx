/**
 * The hint at the moment it is needed (TERM-150): a turn running longer than a minute, on a
 * computer whose remote access is off and that this window can turn on, shows one quiet line under
 * the turn's own time, "Turn on Remote Access to follow this from your phone.", with Turn On and a
 * close glyph; turned on or closed, it is kept as a page flag and never shows again. Under a
 * minute, with remote access on, on a phone's own server or from afar, there is none.
 */
import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent, PageFlags, TurnView } from '@localix-code/contracts'

import { FlagsProvider } from '../src/flags.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import type { RemoteModel } from '../src/machines/remote-access.tsx'
import { RemoteAccessProvider } from '../src/machines/remote-access.tsx'
import { TurnLine } from '../src/session/turn-line.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
beforeAll(() => {
  Object.assign(globalThis, { SVGElement: page.SVGElement })
  MotionGlobalConfig.skipAnimations = true
})
afterAll(() => {
  setSystemTime()
  return page.happyDOM.close()
})

const NOW = 1_800_000_000_000
const OFF: RemoteModel = {
  on: false,
  link: 'offline',
  phone: false,
  address: null,
  account: 'in',
  signInPage: null,
}
const HINT = 'Turn on Remote Access to follow this from your phone.'

function draw(since: number, remote: RemoteModel | null, flags: PageFlags = {}) {
  setSystemTime(NOW)
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const turn: TurnView = { state: 'running', since, stopReason: null }
  act(() =>
    root.render(
      <HostProvider value={host}>
        <FlagsProvider value={flags}>
          <RemoteAccessProvider value={remote}>
            <TurnLine turn={turn} asking={false} />
          </RemoteAccessProvider>
        </FlagsProvider>
      </HostProvider>,
    ),
  )
  const done = () => {
    act(() => root.unmount())
    element.remove()
  }
  const press = (words: string) =>
    act(() =>
      (Array.from(element.querySelectorAll('button')) as unknown as HTMLButtonElement[])
        .find(
          (button) => button.textContent === words || button.getAttribute('aria-label') === words,
        )
        ?.click(),
    )
  return { element, posted, press, done }
}

test('past a minute with remote access off, the line offers Turn On', () => {
  const { element, posted, press, done } = draw(NOW - 61_000, OFF)
  expect(element.textContent).toContain(HINT)
  press('Turn On')
  expect(posted).toEqual([
    { type: 'remote.set', on: true },
    { type: 'flag', name: 'remote-access.hint-done', on: true },
  ])
  done()
})

test('closed, it is kept and does not come back', () => {
  const { posted, press, done } = draw(NOW - 61_000, OFF)
  press('Close')
  expect(posted).toEqual([{ type: 'flag', name: 'remote-access.hint-done', on: true }])
  done()
  const again = draw(NOW - 61_000, OFF, { 'remote-access.hint-done': true })
  expect(again.element.textContent).not.toContain(HINT)
  again.done()
})

test('none under a minute, with remote access on, on a phone’s own server, or from afar', () => {
  for (const [since, remote] of [
    [NOW - 30_000, OFF],
    [NOW - 61_000, { ...OFF, on: true, link: 'connected' }],
    [NOW - 61_000, { ...OFF, phone: true }],
    [NOW - 61_000, null],
  ] as const) {
    const { element, done } = draw(since, remote)
    expect(element.textContent).not.toContain(HINT)
    done()
  }
})

test('none before localixd has answered the flags', () => {
  setSystemTime(NOW)
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  const host = { post: () => undefined } as unknown as UiHost
  act(() =>
    root.render(
      <HostProvider value={host}>
        <FlagsProvider value={null}>
          <RemoteAccessProvider value={OFF}>
            <TurnLine
              turn={{ state: 'running', since: NOW - 61_000, stopReason: null }}
              asking={false}
            />
          </RemoteAccessProvider>
        </FlagsProvider>
      </HostProvider>,
    ),
  )
  expect(element.textContent).not.toContain(HINT)
  act(() => root.unmount())
})
