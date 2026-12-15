/**
 * Settings › General › Finished commands, as a person reads and changes it: localixd's value
 * chosen, its five choices, and a change sent to localixd to keep for every client.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import { FinishedCommands } from '../src/home/settings-look.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

test('the value localixd keeps is chosen, and a choice goes to localixd', () => {
  const posted: Intent[] = []
  const host = { post: (intent: Intent) => posted.push(intent) } as unknown as UiHost
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <FinishedCommands value="5m" />
      </HostProvider>,
    ),
  )
  const select = element.querySelector('select') as unknown as HTMLSelectElement | null
  expect(element.textContent).toContain('Finished commands')
  expect(select?.value).toBe('5m')
  expect([...(select?.options ?? [])].map((option) => option.textContent)).toEqual([
    'After 10 Seconds',
    'After 30 Seconds',
    'After 1 Minute',
    'After 5 Minutes',
    'Never',
  ])
  if (select === null) return
  select.value = 'off'
  act(
    () =>
      void select.dispatchEvent(new page.Event('change', { bubbles: true }) as unknown as Event),
  )
  expect(posted).toEqual([{ type: 'setting', field: 'commandNotice', value: 'off' }])
  act(() => root.unmount())
})
