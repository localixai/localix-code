/**
 * Menu and bottom-sheet drawer contracts (`menu.tsx`, `drawer.tsx`, `controls.css`, `phone.css`):
 * menus keep their accessible label and leading icons, a sheet opened with `head={{}}` shows a
 * compact title header and Close button, and touch sheets use an elevated frosted surface with
 * solid reduced-transparency and high-contrast fallbacks while preserving leading icons.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { Drawer } from '../src/controls/drawer.tsx'
import { Menu } from '../src/controls/menu.tsx'
import { Icon } from '../src/icons/icon.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const roots: Root[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
})

afterAll(async () => {
  await page.happyDOM.close()
})

test('menu renders entries with leading icons under its accessible label and picks cleanly', async () => {
  const picked: string[] = []
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => {
    root.render(
      <Menu
        label="Computers"
        entries={[
          { id: 'm1', label: 'RSARYEV', lead: <Icon name="computer" />, checked: true },
          { id: 'add', label: 'Add Computer…', lead: <Icon name="plus" /> },
        ]}
        pick={(entry) => picked.push(entry.id)}
        trigger={(props) => (
          <button {...props} type="button">
            RSARYEV
          </button>
        )}
      />,
    )
  })
  const trigger = host.querySelector<HTMLButtonElement>('button')
  await act(async () => {
    trigger?.click()
  })
  const list = document.querySelector('[role="menu"]')
  expect(list?.getAttribute('aria-label')).toBe('Computers')
  expect(list?.querySelectorAll('.lx-list-lead .lx-icon')).toHaveLength(2)
  const add = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
    item.textContent?.includes('Add Computer…'),
  )
  await act(async () => {
    add?.click()
  })
  expect(picked).toEqual(['add'])
  host.remove()
})

/** A menu of `count` rows, the first the one it stands on now, opened. */
async function opened(count: number) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  const more = Array.from({ length: count - 1 }, (_, at) => ({
    id: `p${at}`,
    label: `Project ${at}`,
  }))
  await act(async () =>
    root.render(
      <Menu
        label="Projects"
        filter="Find a project"
        entries={[{ id: 'here', label: 'Here', checked: true }, ...more]}
        pick={() => undefined}
        trigger={(props) => <button {...props} type="button" />}
      />,
    ),
  )
  await act(async () => host.querySelector('button')?.click())
  const at = document.activeElement
  const row = document.getElementById(at?.getAttribute('aria-activedescendant') ?? '')
  const said = [at?.getAttribute('role'), at?.getAttribute('aria-label')]
  return { at, said, row, box: row?.closest('.lx-list')?.getAttribute('role') }
}

test('what has the focus in a menu says it is one, and which row the keys are on', async () => {
  const { at, said, row, box } = await opened(3)
  expect(said).toEqual(['menu', 'Projects'])
  expect(at?.contains(row)).toBe(true)
  expect([row?.getAttribute('role'), row?.getAttribute('aria-checked')]).toEqual([
    'menuitemradio',
    'true',
  ])
  expect(box).toBe('none')
})

test('a menu long enough for a filter is a field over a list of options', async () => {
  const { said, row, box } = await opened(12)
  expect(said).toEqual(['combobox', 'Filter projects'])
  expect([row?.getAttribute('role'), box]).toEqual(['option', 'listbox'])
})

test('a menu sheet drawer shows its compact title header and closes via its Close button', async () => {
  let closed = 0
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => {
    root.render(
      <Drawer
        open
        close={() => {
          closed += 1
        }}
        title="Computers"
        head={{}}
        fit
      >
        <p>rows</p>
      </Drawer>,
    )
  })
  const head = document.querySelector('.lx-sheet-head')
  expect(head?.querySelector('.lx-sheet-name')?.textContent).toBe('Computers')
  const close = head?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')
  expect(close).not.toBeNull()
  await act(async () => {
    close?.click()
  })
  expect(closed).toBe(1)
  host.remove()
})

test('under a finger a menu is a sheet of its rows alone, named for a screen reader', async () => {
  const was = { matchMedia: globalThis.matchMedia, CustomEvent: globalThis.CustomEvent }
  Object.assign(globalThis, {
    matchMedia: (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
    CustomEvent: page.CustomEvent,
  })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => {
    root.render(
      <Menu
        label="Page"
        entries={[{ id: 'find', label: 'Find in Page' }]}
        pick={() => undefined}
        trigger={(props) => (
          <button {...props} type="button">
            More
          </button>
        )}
      />,
    )
  })
  await act(async () => host.querySelector('button')?.click())
  const sheet = document.querySelector('[role="dialog"]')
  expect(sheet?.querySelector('[role="menu"]')?.textContent).toBe('Find in Page')
  expect(sheet?.querySelector('.lx-sheet-head')).toBeNull()
  // The sheet tells its layers as it goes, by events of the page it is in.
  await act(async () => root.unmount())
  Object.assign(globalThis, was)
  host.remove()
})

test('a touch sheet is elevated, with solid fallbacks where glass is not wanted', () => {
  const srcDir = join(import.meta.dir, '..', 'src')
  const phoneCss = readFileSync(join(srcDir, 'styles', 'phone.css'), 'utf8')
  const controlsCss = readFileSync(join(srcDir, 'styles', 'controls.css'), 'utf8')
  expect(phoneCss).not.toContain('.lx-list-lead:has(> .lx-icon)')
  expect(phoneCss).toContain('.lx-list-entry[data-selected]::after')
  expect(controlsCss).toContain('backdrop-filter: blur(')
  expect(controlsCss).toContain('prefers-reduced-transparency: reduce')
  expect(controlsCss).toContain('prefers-contrast: more')
})
