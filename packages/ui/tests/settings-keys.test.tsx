/**
 * Settings' keyboard shortcuts as a person uses them: the chip of a shortcut pressed records the
 * next chord and the row shows it; ⌫ alone removes the shortcut; a chord another shortcut has
 * asks first and moves only on Use Here; Reset All asks, then puts every chord back.
 */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { KeysSection } from '../src/home/settings-keys.tsx'
import { bindings, resetKeys } from '../src/workspace/shortcuts.ts'
import { openPage, typeInto } from './support/page.ts'

const page = openPage()

// The chords are drawn as on a Mac.
const realNavigator = globalThis.navigator
beforeAll(() => {
  Object.defineProperty(globalThis, 'navigator', {
    value: { platform: 'MacIntel' },
    configurable: true,
  })
})
afterAll(async () => {
  Object.defineProperty(globalThis, 'navigator', { value: realNavigator, configurable: true })
  await page.happyDOM.close()
})

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
  resetKeys()
})

async function drawn() {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<KeysSection />))
  return node
}

const chip = (node: HTMLElement, title: string) => {
  const found = node.querySelector<HTMLButtonElement>(`button[aria-label^="${title}:"]`)
  if (found === null) throw new Error(`no chip for ${title}`)
  return found
}

const button = (node: HTMLElement, words: string) => {
  const found = [...node.querySelectorAll('button')].find((each) => each.textContent === words)
  if (found === undefined) throw new Error(`no button ${words}`)
  return found
}

async function click(target: HTMLElement) {
  await act(async () => target.click())
}

async function key(code: string, keyName: string, mods: Record<string, boolean> = {}) {
  await act(async () => {
    const init = { code, key: keyName, bubbles: true, cancelable: true, ...mods }
    window.dispatchEvent(new page.KeyboardEvent('keydown', init) as unknown as Event)
    window.dispatchEvent(new page.KeyboardEvent('keyup', init) as unknown as Event)
  })
}

const caps = (target: HTMLElement) =>
  [...target.querySelectorAll('.lx-keycap')].map((cap) => cap.textContent)

test('the shortcuts stand in a section per group, each chord as keycaps', async () => {
  const node = await drawn()
  const groups = [...node.querySelectorAll('.lx-settings-section-title')].map(
    (title) => title.textContent,
  )
  expect(groups).toEqual(['Project', 'Tabs', 'Pane', 'Edit', 'Window', 'Localix Code'])
  expect(caps(chip(node, 'New Work Session'))).toEqual(['⌥', '⌘', 'N'])
  expect(caps(chip(node, 'Show a Tab by Its Place'))).toEqual(['⌘', '1…8'])
})

test('a chip pressed records the next chord, and the row shows it with its reset', async () => {
  const node = await drawn()
  await click(chip(node, 'Search…'))
  expect(chip(node, 'Search…').textContent).toBe('Press keys…')
  await key('KeyK', 'k')
  expect(chip(node, 'Search…').textContent).toBe('K: add ⌘, ⌃ or ⌥')
  await key('KeyY', 'y', { metaKey: true, shiftKey: true })
  expect(caps(chip(node, 'Search…'))).toEqual(['⇧', '⌘', 'Y'])
  expect(bindings().search).toBe('shift+cmd+y')
  const reset = node.querySelector('button[aria-label="Reset Search…"]')
  expect(reset?.getAttribute('data-shown')).toBe('true')
  expect(reset?.getAttribute('title')).toBe('Reset to ⌘P')
})

test('⌫ alone removes the shortcut, and Escape leaves it as it was', async () => {
  const node = await drawn()
  await click(chip(node, 'Chat'))
  await key('Escape', 'Escape')
  expect(caps(chip(node, 'Chat'))).toEqual(['⇧', '⌘', 'K'])
  await click(chip(node, 'Chat'))
  await key('Backspace', 'Backspace')
  expect(chip(node, 'Chat').textContent).toBe('None')
  expect(bindings().chat).toBeNull()
})

test('a chord another shortcut has asks, and moves only on Use Here', async () => {
  const node = await drawn()
  await click(chip(node, 'Settings…'))
  await key('KeyN', 'n', { metaKey: true, altKey: true })
  const ask = node.querySelector('.lx-pref-ask')
  expect(ask?.textContent).toContain('⌥⌘N is New Work Session’s. Give it to Settings…?')
  expect(bindings().settings).toBe('cmd+,')
  await click(button(node, 'Use Here'))
  expect(bindings().settings).toBe('alt+cmd+n')
  expect(bindings()['new-work-session']).toBeNull()
  expect(node.querySelector('.lx-pref-ask')).toBeNull()
})

test('Reset All asks, then puts every chord back', async () => {
  const node = await drawn()
  await click(chip(node, 'Chat'))
  await key('Delete', 'Delete')
  await click(button(node, 'Reset All Shortcuts'))
  expect(node.textContent).toContain('Every shortcut back to its default?')
  await click(button(node, 'Reset All'))
  expect(bindings().chat).toBe('cmd+shift+k')
  expect(button(node, 'Reset All Shortcuts').disabled).toBe(true)
})

test('a search by keys shows the shortcuts that hold them', async () => {
  const node = await drawn()
  const field = node.querySelector('input[type="search"]') as unknown as HTMLInputElement
  await act(async () => typeInto(field, 'cmd w'))
  const titles = [...node.querySelectorAll('.lx-settings-row-label')].map((at) => at.textContent)
  expect(titles).toEqual(['Close Project', 'Close Tab'])
})
