/**
 * Settings › General › Agent access, where the host serves its window to its chats' agents: on by
 * default, kept on this device, and offered nowhere else (a host that serves no window). Chrome for
 * agents beside it: off by default, shown only while Agent access is on, which it needs.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { askSettings } from '../src/workspace/settings-at.ts'
import { SettingsPage } from '../src/home/settings-page.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { preferences, setPreference } from '../src/lib/preferences.ts'
import { SlotsProvider } from '../src/slots.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => {
  // The run's other files read the same preferences: they are left as they are by default.
  setPreference('agentAccess', true)
  setPreference('agentChrome', false)
  page.close()
})

const idle = (): unknown =>
  new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
const host = new Proxy(idle() as object, {
  get: (_target, key) => (key === 'post' ? (_intent: Intent) => undefined : idle()),
}) as UiHost

function drawn(agentWindow: boolean) {
  askSettings('general')
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={agentWindow ? { agentWindow: true } : {}}>
          <SettingsPage state={EMPTY_STATE} />
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  return { element, root }
}

test('offered where the window is served: on by default, off at a choice', () => {
  const { element, root } = drawn(true)
  expect(element.textContent).toContain('Agent access')
  const toggle = [...element.querySelectorAll('[role="switch"]')].find((each) =>
    each.textContent?.startsWith('Agent access'),
  ) as unknown as HTMLButtonElement | undefined
  expect(preferences().agentAccess).toBe(true)
  if (toggle === undefined) throw new Error('no Agent access switch')
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  act(() => toggle.click())
  expect(preferences().agentAccess).toBe(false)
  act(() => root.unmount())
})

const switchOf = (element: ReturnType<typeof drawn>['element'], name: string) =>
  [...element.querySelectorAll('[role="switch"]')].find((each) =>
    each.textContent?.startsWith(name),
  ) as unknown as HTMLButtonElement | undefined

test('Chrome for agents: off by default, offered only while Agent access is on', () => {
  setPreference('agentAccess', true)
  const { element, root } = drawn(true)
  const chrome = switchOf(element, 'Chrome for agents')
  if (chrome === undefined) throw new Error('no Chrome for agents switch')
  expect(chrome.getAttribute('aria-checked')).toBe('false')
  act(() => chrome.click())
  expect(preferences().agentChrome).toBe(true)
  const access = switchOf(element, 'Agent access')
  act(() => access?.click())
  expect(switchOf(element, 'Chrome for agents')).toBeUndefined()
  act(() => root.unmount())
})

test('not offered where the host serves no window', () => {
  const { element, root } = drawn(false)
  expect(element.textContent).not.toContain('Agent access')
  expect(element.textContent).not.toContain('Chrome for agents')
  act(() => root.unmount())
})
