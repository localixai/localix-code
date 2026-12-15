/**
 * The window's look: the themes in the one token sheet (light and dark from one ladder of ink, the
 * coats of the glass at each level, the frame's measures); and the transparency, a setting shown
 * only where the window is told it has glass, put on the page as `data-level` for the coat the page
 * draws.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { Transparency } from '../src/home/settings-glass.tsx'
import {
  applyPreferences,
  DEFAULTS,
  followOtherWindows,
  preferences,
  setPreference,
  watchPreferences,
} from '../src/lib/preferences.ts'
import { openPage } from './support/page.ts'

const page = openPage()
Object.assign(globalThis, { localStorage: page.localStorage })
afterAll(async () => {
  await page.happyDOM.close()
})

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  document.documentElement.removeAttribute('data-glass')
  setPreference('glass', DEFAULTS.glass)
})

const TOKENS = readFileSync(
  Bun.resolveSync('@localix-code/ui-kit/tokens.css', import.meta.dir),
  'utf8',
).replace(/\s+/g, ' ')

test("the window's look has its inks, its coats and its frame in the token sheet", () => {
  expect(TOKENS).toContain('--lx-tone: light-dark(#1d1d1f, #ececec);')
  expect(TOKENS).toContain('--lx-ground: light-dark(#f7f7f7, #070707);')
  expect(TOKENS).toContain('--lx-coat-low: light-dark(rgb(247 247 247 / 0.8), rgb(7 7 7 / 0.85));')
  expect(TOKENS).toContain(
    '--lx-coat-standard: light-dark(rgb(247 247 247 / 0.6), rgb(7 7 7 / 0.7));',
  )
  expect(TOKENS).toContain('--lx-coat-high: light-dark(rgb(247 247 247 / 0.3), rgb(7 7 7 / 0.4));')
  for (const measure of ['bar: 38px', 'tabs: 32px', 'tools: 40px', 'status: 24px', 'buttons: 78px'])
    expect(TOKENS).toContain(`--lx-frame-${measure};`)
})

async function drawn() {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<Transparency />))
  return node
}

test('the transparency is offered only where the window is told it has glass', async () => {
  const node = await drawn()
  expect(node.textContent).toBe('')
  await act(async () => {
    document.documentElement.setAttribute('data-glass', '')
    await new Promise((done) => setTimeout(done, 0))
  })
  expect(node.textContent).toContain('Transparency')
})

test('a level chosen is put on the page for the coat, Standard at first', async () => {
  applyPreferences()
  expect(document.documentElement.dataset['level']).toBe('standard')
  document.documentElement.setAttribute('data-glass', '')
  const node = await drawn()
  const select = node.querySelector('select')
  expect([...(select?.options ?? [])].map((one) => one.textContent)).toEqual([
    'Low',
    'Standard',
    'High',
    'Off',
  ])
  await act(async () => setPreference('glass', 'low'))
  expect(document.documentElement.dataset['level']).toBe('low')
})

test('a transparency set in another window reaches this one, on its page and to its watchers', () => {
  followOtherWindows()
  const told: string[] = []
  const stop = watchPreferences(() => told.push(preferences().glass))
  // Another window writes the shared store; this one is told by the page's `storage` event.
  page.localStorage.setItem('lx-preferences', JSON.stringify({ glass: 'high' }))
  page.dispatchEvent(new page.StorageEvent('storage', { key: 'lx-preferences' }))
  expect(document.documentElement.dataset['level']).toBe('high')
  expect(preferences().glass).toBe('high')
  expect(told).toEqual(['high'])
  stop()
})
