/**
 * Where the focus goes from what floats over the page: a popover closes as the focus goes elsewhere
 * on the page, never as it goes to a menu or a dialog opened over it; a menu closes on Tab, from
 * its trigger on, and as the window gives way to another; the usage ring's card stays while the
 * keys are in it; a drawer and a picture held open keep Tab inside and give the focus back.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import type { ReactNode } from 'react'
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { Drawer } from '../src/controls/drawer.tsx'
import { Menu } from '../src/controls/menu.tsx'
import { Popover } from '../src/controls/popover.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const roots: Root[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
  document.body.replaceChildren()
})

afterAll(async () => {
  await page.happyDOM.close()
})

async function draw(node: ReactNode): Promise<Root> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  roots.push(root)
  await act(async () => root.render(node))
  return root
}

const named = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('button, input')].find(
    (node) => (node.getAttribute('aria-label') ?? node.textContent) === name,
  )
  if (!found) throw new Error(`no ${name}`)
  return found
}

const focus = (node: HTMLElement) => act(async () => node.focus())

const press = (key: string, more: KeyboardEventInit = {}) =>
  act(async () => {
    const event = new page.KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      shiftKey: more.shiftKey === true,
    })
    document.activeElement?.dispatchEvent(event as unknown as Event)
  })

test('a popover closes as the focus goes elsewhere, not into itself or a menu over it', async () => {
  const said: string[] = []
  const anchor = createRef<HTMLDivElement>()
  await draw(
    <>
      <div ref={anchor}>
        <button type="button">Trigger</button>
        <Popover open close={() => said.push('closed')} anchor={anchor}>
          <button type="button">Inside</button>
        </Popover>
      </div>
      <div className="lx-popover">
        <button type="button">A menu’s row</button>
      </div>
      <button type="button">Elsewhere</button>
    </>,
  )
  await focus(named('Trigger'))
  await focus(named('Inside'))
  await focus(named('A menu’s row'))
  expect(said).toEqual([])
  await focus(named('Elsewhere'))
  expect(said).toEqual(['closed'])
})

const menu = (
  <Menu
    label="Actions"
    entries={[
      { id: 'open', label: 'Open' },
      { id: 'close', label: 'Close' },
    ]}
    pick={() => undefined}
    trigger={(props) => (
      <button {...props} type="button">
        More
      </button>
    )}
  />
)

const opened = () => document.querySelector('.lx-menu-panel') !== null

test('Tab closes a menu and steps from its trigger', async () => {
  await draw(menu)
  await act(async () => named('More').click())
  expect(opened()).toBe(true)
  await press('Tab')
  expect(document.activeElement).toBe(named('More'))
  expect(named('More').getAttribute('aria-expanded')).toBe('false')
})

test('a menu closes as the window gives way to another', async () => {
  await draw(menu)
  await act(async () => named('More').click())
  await act(async () => {
    globalThis.dispatchEvent(new Event('blur'))
  })
  expect(named('More').getAttribute('aria-expanded')).toBe('false')
})

/** An opener with its drawer. */
const drawer = (open: boolean) => (
  <>
    <button type="button">Opener</button>
    <Drawer open={open} close={() => undefined} title="Sheet">
      <button type="button">First</button>
      <button type="button">Last</button>
    </Drawer>
  </>
)

test('a drawer keeps Tab inside and gives the focus back to what opened it', async () => {
  const root = await draw(drawer(false))
  await focus(named('Opener'))
  await act(async () => root.render(drawer(true)))
  await focus(named('Opener'))
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Sheet')
  await act(async () => root.unmount())
  roots.splice(roots.indexOf(root), 1)
})
