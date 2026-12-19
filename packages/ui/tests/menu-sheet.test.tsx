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

test('touch sheets wire a title header, keep leading icons visible, and elevate over the page ground', () => {
  const srcDir = join(import.meta.dir, '..', 'src')
  const menuTsx = readFileSync(join(srcDir, 'controls', 'menu.tsx'), 'utf8')
  const phoneCss = readFileSync(join(srcDir, 'styles', 'phone.css'), 'utf8')
  const controlsCss = readFileSync(join(srcDir, 'styles', 'controls.css'), 'utf8')
  expect(menuTsx).toContain('<Drawer open={open} close={close} title={props.label} head={{}} fit>')
  expect(phoneCss).not.toContain('.lx-list-lead:has(> .lx-icon)')
  expect(phoneCss).toContain('.lx-list-entry[data-selected]::after')
  expect(controlsCss).toContain('backdrop-filter: blur(')
  expect(controlsCss).toContain('prefers-reduced-transparency: reduce')
  expect(controlsCss).toContain('prefers-contrast: more')
})
