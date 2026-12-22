/**
 * Settings › General › Browser alerts asks a browser's own permission: it is offered where the
 * page is in a browser's tab and nowhere else, an app's notices being its system's.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { BrowserAlertsSetting } from '../src/home/settings-look.tsx'
import type { Slots } from '../src/slots.tsx'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const before = globalThis.Notification
globalThis.Notification = Object.assign(() => undefined, {
  permission: 'default',
  requestPermission: async () => 'default',
}) as unknown as typeof Notification
afterAll(() => {
  globalThis.Notification = before
  page.close()
})

function said(slots: Slots): string {
  const element = document.createElement('div')
  document.body.append(element)
  const root = createRoot(element)
  act(() =>
    root.render(
      <SlotsProvider value={slots}>
        <BrowserAlertsSetting mode="all" />
      </SlotsProvider>,
    ),
  )
  const text = element.textContent ?? ''
  act(() => root.unmount())
  return text
}

test('offered in a browser’s tab, never in an app', () => {
  expect(said({ browserAlerts: true })).toContain('Allow this browser')
  expect(said({})).toBe('')
})
