/**
 * The small window's section of Settings: nothing where the host has none; one switch that says what is; while it is on the way to its shortcuts. No chord is said here: Keyboard has them.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { KeysSection } from '../src/home/settings-keys.tsx'
import { SmallWindowSection } from '../src/home/settings-small-window.tsx'
import { preferences, setPreference } from '../src/lib/preferences.ts'
import { takeAnywhereKeys } from '../src/workspace/anywhere.ts'
import { routeNow } from '../src/workspace/window-router.ts'
import { setSmallWindow } from '../src/small-window/switch.ts'
import { openPage } from './support/page.ts'
import { fakeSmallWindow } from './support/small-window.ts'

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
  setPreference('smallWindow', false)
})

async function drawn(what = <SmallWindowSection />) {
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
  gone = setSmallWindow(fakeSmallWindow(null).port)
  await act(async () => undefined)
  expect(document.body.textContent).toBe('')
})

test('one switch, and nothing more while it is off', async () => {
  const shell = fakeSmallWindow()
  gone = setSmallWindow(shell.port)
  const node = await drawn()
  expect(shell.of('on')).toEqual([[false]])
  expect(toggle(node)?.getAttribute('aria-checked')).toBe('false')
  expect(node.querySelectorAll('button')).toHaveLength(1)
  await act(async () => toggle(node)?.click())
  expect(preferences().smallWindow).toBe(true)
  await act(async () => toggle(node)?.click())
  expect(shell.of('on')).toEqual([[false], [true], [false]])
})

test('while on it leads to its shortcuts, found there, and says no chord itself', async () => {
  setPreference('smallWindow', true)
  gone = setSmallWindow(fakeSmallWindow().port)
  const stop = takeAnywhereKeys(() => Promise.resolve())
  const node = await drawn()
  expect(node.querySelector('kbd, .lx-keycap')).toBeNull()
  await act(async () => button(node, 'Shortcuts')?.click())
  expect(routeNow().settings?.section).toBe('keyboard')
  await act(async () => root?.render(<KeysSection />))
  const names = [...node.querySelectorAll('.lx-pref-chord')].map(
    (chip) => chip.getAttribute('aria-label')?.split(':')[0],
  )
  expect(names).toEqual(['Open in Small Window', 'Open Localix Code'])
  // Keyboard opened by its own name shows every shortcut again.
  await act(async () => root?.render(null))
  await act(async () => root?.render(<KeysSection />))
  expect(node.querySelectorAll('.lx-pref-chord').length).toBeGreaterThan(20)
  stop()
})

test('where the shelf is, is chosen by its picture or the arrows, and said in words', async () => {
  setPreference('smallWindow', true)
  setPreference('smallEdge', 'right')
  gone = setSmallWindow(fakeSmallWindow().port)
  const node = await drawn()
  const places = () => [...node.querySelectorAll<HTMLElement>('[role="radio"]')]
  const chosen = () =>
    places()
      .filter((each) => each.getAttribute('aria-checked') === 'true')
      .map((each) => each.getAttribute('aria-label'))
  expect(places().map((each) => each.getAttribute('aria-label'))).toEqual([
    'Left',
    'Top',
    'Notch',
    'Bottom',
    'Right',
  ])
  expect(places().every((each) => each.querySelector('svg') !== null)).toBe(true)
  await act(async () => places()[2]?.click())
  expect([preferences().smallEdge, ...chosen()]).toEqual(['notch', 'Notch'])
  expect(node.textContent).toContain('Round the notch')
  const key = new page.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
  await act(async () => void places()[2]?.dispatchEvent(key as unknown as Event))
  expect([preferences().smallEdge, ...chosen()]).toEqual(['bottom', 'Bottom'])
  // One stop of the Tab key.
  expect(places().filter((each) => each.tabIndex === 0)).toHaveLength(1)
  await act(async () => setPreference('smallEdge', 'right'))
})
