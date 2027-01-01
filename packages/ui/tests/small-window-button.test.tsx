/**
 * The way into the small window at the side's foot: one press opens it, with no step before.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { preferences, setPreference } from '../src/lib/preferences.ts'
import { SmallWindowButton } from '../src/small-window/open-button.tsx'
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
  document.body.innerHTML = ''
  setPreference('smallWindow', false)
})

async function drawn(there?: null) {
  const shell = fakeSmallWindow(there)
  gone = setSmallWindow(shell.port)
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<SmallWindowButton />))
  return shell
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.getAttribute('aria-label') === label || each.textContent === label,
  )

test('an app with no small window has no door to it', async () => {
  await drawn(null)
  expect(document.querySelector('button')).toBeNull()
})

test('one press opens it, turned on by that', async () => {
  const shell = await drawn()
  await act(async () => button('Open in Small Window')?.click())
  expect(shell.of('open')).toHaveLength(1)
  expect(preferences().smallWindow).toBe(true)
})
