/**
 * The person's Appearance wins over the system's, in every host: the page is told it on its root
 * (`data-appearance`), whose rule in the page's sheet sets the colour scheme, so a build that
 * stands in for `light-dark` with the system's media query still follows the person's choice.
 * Light and Dark hold whatever the system is; System leaves it to the system as it changes. What
 * draws its own colours (the code editor) reads the same answer.
 */
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'

import { applyPreferences, pageDark, preferences } from '../src/lib/preferences.ts'

let window: Window

beforeEach(() => {
  window = new Window()
  Object.assign(globalThis, { window, document: window.document })
})

afterEach(async () => {
  await window.happyDOM.close()
})

const root = () => window.document.documentElement

test('the root is told the Appearance, and no inline scheme stands in its way', () => {
  for (const theme of ['light', 'dark', 'system'] as const) {
    applyPreferences({ ...preferences(), theme })
    expect(root().dataset['appearance']).toBe(theme)
    expect(root().style.colorScheme).toBe('')
  }
})

test('the page’s sheet sets each Appearance’s scheme on the root', () => {
  const sheet = readFileSync(new URL('../src/styles/page.css', import.meta.url), 'utf8')
  expect(sheet).toMatch(/:root\[data-appearance='light'\]\s*\{\s*color-scheme: light;/)
  expect(sheet).toMatch(/:root\[data-appearance='dark'\]\s*\{\s*color-scheme: dark;/)
  expect(sheet).toMatch(/:root\[data-appearance='system'\]\s*\{\s*color-scheme: light dark;/)
})

/** Whether the page is dark under `theme` with the system dark or not. */
const at = (theme: 'light' | 'dark' | 'system', systemDark: boolean) =>
  pageDark({ ...preferences(), theme }, systemDark)

test('Light and Dark hold whatever the system is; System follows it', () => {
  expect(at('light', true)).toBe(false)
  expect(at('dark', false)).toBe(true)
  expect(at('system', true)).toBe(true)
  expect(at('system', false)).toBe(false)
})
