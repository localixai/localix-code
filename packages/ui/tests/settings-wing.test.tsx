/**
 * Localix Wing's section of Settings: nothing where the host has no Wing; one switch, off until
 * chosen, that says what is; while it is on the way to its shortcut, the ideas, and the
 * system's leaves only while they are missing. No chord is said here: Keyboard has them.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { KeysSection } from '../src/home/settings-keys.tsx'
import { WingSection } from '../src/home/settings-wing.tsx'
import { preferences, setPreference } from '../src/lib/preferences.ts'
import { takeAnywhereKeys } from '../src/workspace/anywhere.ts'
import { routeNow } from '../src/workspace/window-router.ts'
import { setWing } from '../src/wing/wing-on.ts'
import { openPage } from './support/page.ts'
import { fakeWing } from './support/wing.ts'

const page = openPage()
afterAll(() => page.close())

let root: Root | null = null
let gone = () => {}
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  gone()
  gone = () => {}
  document.body.innerHTML = ''
  setPreference('wing', false)
})

async function drawn(what = <WingSection />) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(what))
  return node
}

const toggle = (node: HTMLElement) => node.querySelector<HTMLButtonElement>('[role="switch"]')
const button = (node: HTMLElement, words: string) =>
  [...node.querySelectorAll('button')].find((each) => each.textContent?.startsWith(words))

test('a host with no way to other apps shows nothing of it', async () => {
  expect((await drawn()).textContent).toBe('')
  gone = setWing(fakeWing(null).port)
  await act(async () => undefined)
  expect(document.body.textContent).toBe('')
})

test('one switch, off until chosen', async () => {
  const shell = fakeWing()
  gone = setWing(shell.port)
  const node = await drawn()
  expect(shell.of('on')).toEqual([[false]])
  expect(toggle(node)?.getAttribute('aria-checked')).toBe('false')
  expect(node.querySelectorAll('button')).toHaveLength(1)
  await act(async () => toggle(node)?.click())
  expect(preferences().wing).toBe(true)
  await act(async () => toggle(node)?.click())
  expect(shell.of('on')).toEqual([[false], [true], [false]])
})

test('while on it leads to its shortcuts, found there, and says no chord itself', async () => {
  setPreference('wing', true)
  gone = setWing(fakeWing().port)
  const stop = takeAnywhereKeys(() => Promise.resolve())
  const node = await drawn()
  expect(node.querySelector('kbd, .lx-keycap')).toBeNull()
  await act(async () => button(node, 'Shortcuts')?.click())
  expect(routeNow().settings?.section).toBe('keyboard')
  await act(async () => root?.render(<KeysSection />))
  const names = [...node.querySelectorAll('.lx-pref-chord')].map(
    (chip) => chip.getAttribute('aria-label')?.split(':')[0],
  )
  expect(names).toEqual(['Open Wing', 'Open Localix Code'])
  // Keyboard opened by its own name shows every shortcut again.
  await act(async () => root?.render(null))
  await act(async () => root?.render(<KeysSection />))
  expect(node.querySelectorAll('.lx-pref-chord').length).toBeGreaterThan(20)
  stop()
})

test('the system’s leaves are asked for only while it is on and has not them', async () => {
  const shell = fakeWing({ reads: false, sees: false })
  gone = setWing(shell.port)
  const node = await drawn()
  expect(button(node, 'Allow')).toBeUndefined()
  await act(async () => toggle(node)?.click())
  const allows = () =>
    [...node.querySelectorAll('button')].filter(({ textContent }) => textContent === 'Allow…')
  expect(allows().map((each) => each.getAttribute('aria-label'))).toEqual([
    'Allow Accessibility',
    'Allow Screen Recording',
  ])
  await act(async () => allows()[0]?.click())
  expect(shell.of('allow')).toEqual([['reads']])
  // The person gave it in the system's settings and came back.
  const looks = shell.of('look').length
  window.dispatchEvent(new page.Event('focus') as unknown as Event)
  expect(shell.of('look').length).toBe(looks + 1)
  await act(async () => shell.lets({ reads: true, sees: true }))
  expect(button(node, 'Allow')).toBeUndefined()
})
