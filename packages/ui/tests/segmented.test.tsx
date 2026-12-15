/**
 * The segmented control, one for the dock's radios and a side's tabs: the role its children take,
 * which one is selected and in the tab order, a click, the arrow keys moving round the row, and a
 * choice's count.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Segmented } from '../src/controls/segmented.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    KeyboardEvent: page.KeyboardEvent,
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

const CHOICES = [
  { value: 'sessions', label: 'Sessions' },
  { value: 'files', label: 'Files' },
  { value: 'git', label: 'Git' },
] as const
type Tab = (typeof CHOICES)[number]['value']

async function drawn(value: Tab | null, role?: 'tablist' | 'radiogroup') {
  const picked: Tab[] = []
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(
      <Segmented
        label="Side"
        choices={CHOICES}
        value={value}
        pick={(v) => void picked.push(v)}
        role={role ?? 'radiogroup'}
      />,
    )
  })
  const buttons = [...host.querySelectorAll('button')]
  const key = async (name: string) => {
    await act(async () => {
      host.firstElementChild?.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true }),
      )
    })
  }
  return {
    host,
    buttons,
    picked,
    key,
    done: async () => {
      await act(async () => root.unmount())
    },
  }
}

test('as tabs, the chosen one is selected and the only one in the tab order', async () => {
  const { host, buttons, done } = await drawn('files', 'tablist')
  expect(host.firstElementChild?.getAttribute('role')).toBe('tablist')
  expect(buttons.map((b) => b.getAttribute('role'))).toEqual(['tab', 'tab', 'tab'])
  expect(buttons.map((b) => b.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false'])
  expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1])
  await done()
})

test('as radios (the default), the chosen one is checked', async () => {
  const { buttons, done } = await drawn('git')
  expect(buttons.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
  await done()
})

test('with nothing chosen, the first one takes the tab order', async () => {
  const { buttons, done } = await drawn(null)
  expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1])
  await done()
})

test('a click picks; the arrows move round the row', async () => {
  const { buttons, picked, key, done } = await drawn('sessions', 'tablist')
  await act(async () => buttons[2]?.click())
  await key('ArrowLeft')
  await key('ArrowRight')
  await key('Enter')
  expect(picked).toEqual(['git', 'git', 'files'])
  await done()
})

test('a choice may carry a count after its name, one of nothing marked quieter', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const choices = [
    { value: 'all', label: 'All', count: 3 },
    { value: 'files', label: 'Files', count: 0 },
    { value: 'git', label: 'Git' },
  ] as const
  await act(async () => {
    root.render(<Segmented label="Search in" choices={choices} value="all" pick={() => {}} />)
  })
  const counts = [...host.querySelectorAll('.lx-segment-count')]
  expect(counts.map((count) => count.textContent)).toEqual(['3', '0'])
  expect(counts.map((count) => count.hasAttribute('data-none'))).toEqual([false, true])
  await act(async () => root.unmount())
})
