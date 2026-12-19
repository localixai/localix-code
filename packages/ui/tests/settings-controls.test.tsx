/**
 * Settings Appearance controls (`settings-controls.tsx`, `settings.css`, `prefs.css`): compact
 * controls stay right-aligned once the column reaches 22rem (avoiding left/right jumping on Fold
 * split widths), wide controls like Color mode remain full-width until 34rem, and Terminal font
 * size keeps its monospace sample on a full-width block underneath so narrow columns never crush
 * it against the stepper.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { FontSize } from '../src/home/settings-controls.tsx'
import { FONT, keepFont } from '../src/terminals/terminal-pad.ts'
import { openPage } from './support/page.ts'

const page = openPage()
const roots: Root[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
  keepFont(FONT.first)
})

afterAll(async () => {
  await page.happyDOM.close()
})

test('Terminal font size places its monospace sample on its own full-width block below the stepper row', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => {
    root.render(<FontSize />)
  })
  const wrapper = host.querySelector('.lx-pref-font-row')
  expect(wrapper).not.toBeNull()
  const row = wrapper?.querySelector(':scope > .lx-settings-row[data-inline="true"]')
  expect(row).not.toBeNull()
  // The sample stands outside the inline label/stepper flex row so it gets the full column width.
  expect(row?.querySelector('.lx-pref-sample')).toBeNull()
  const sample = wrapper?.querySelector<HTMLElement>(':scope > .lx-pref-sample')
  expect(sample?.tagName).toBe('PRE')
  expect(sample?.style.fontSize).toBe(`${FONT.first}px`)
  const increase = row?.querySelector<HTMLButtonElement>(
    'button[aria-label="Increase Terminal font size"]',
  )
  await act(async () => {
    increase?.click()
  })
  expect(sample?.style.fontSize).toBe(`${FONT.first + 1}px`)
  host.remove()
})

test('settings rows inline compact controls from 22rem while keeping wide rows stacked until 34rem', () => {
  const settingsCss = readFileSync(
    join(import.meta.dir, '..', '..', 'ui-kit', 'src', 'styles', 'settings.css'),
    'utf8',
  )
  expect(settingsCss).toContain('@container (min-width: 22rem)')
  expect(settingsCss).toContain('.lx-settings-row-wide')
  expect(settingsCss).toContain('@container (min-width: 34rem)')
})
