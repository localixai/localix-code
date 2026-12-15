/**
 * The settings' primitives as a person meets them (PLT-017): a section's title names it, with no
 * card drawn under it; a row's label focuses its control; a held thing that is not in effect
 * steps back; a section with no title still holds its rows.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { SettingsItemRow, SettingsNotice, SettingsRow, SettingsSection } from '../src/index.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    MouseEvent: page.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})

afterAll(() => page.close())

/** `tree` drawn into a fresh node of the page, which is returned. */
function drawn(tree: ReactNode): HTMLElement {
  const host = document.createElement('div')
  document.body.append(host)
  act(() => createRoot(host).render(tree))
  return host
}

test("a section is named by its title, draws no card, and a row's label focuses its control", () => {
  const host = drawn(
    <SettingsSection title="Sign-in methods" description="Where you sign in from">
      <SettingsRow label="Name" labelFor="name" hint="As others see it">
        <input id="name" />
      </SettingsRow>
      <SettingsRow label="Photo" inline>
        <img alt="" />
      </SettingsRow>
      <SettingsItemRow title="GitHub" detail="Linked" muted>
        <button type="button">Unlink</button>
      </SettingsItemRow>
    </SettingsSection>,
  )
  const section = host.querySelector('section') as HTMLElement
  const title = host.querySelector('h2') as HTMLElement
  expect(section.getAttribute('aria-labelledby')).toBe(title.id)
  expect(section.className).toBe('lx-settings-section')
  expect(host.querySelector('label')?.getAttribute('for')).toBe('name')
  expect(host.querySelector('.lx-settings-item-row')?.getAttribute('data-muted')).toBe('true')
  expect(host.querySelectorAll('.lx-settings-rows > *')).toHaveLength(3)
  const rows = [...host.querySelectorAll('.lx-settings-row')]
  expect(rows.map((row) => row.getAttribute('data-inline'))).toEqual([null, 'true'])
})

test('a section with no title holds its rows, and says as a row what a change could not do', () => {
  const host = drawn(
    <SettingsSection>
      <SettingsRow label="Delete account" hint="Removes your account.">
        <button type="button">Delete account</button>
      </SettingsRow>
      <SettingsNotice>Localix could not delete the account.</SettingsNotice>
    </SettingsSection>,
  )
  expect(host.querySelector('h2')).toBeNull()
  expect(host.querySelector('section')?.getAttribute('aria-labelledby')).toBeNull()
  expect(host.querySelector('.lx-settings-rows')?.children).toHaveLength(2)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    'Localix could not delete the account.',
  )
})
