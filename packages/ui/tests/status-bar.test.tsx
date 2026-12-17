/**
 * The window's foot as a person reads it from the left (docs/ui.md "The frame"): the cup (Buy Us
 * a Coffee, the lab's tip page) and Settings come first, localixd's item stays on the right where
 * the desktop keeps it, and a press on the cup asks for the tip page.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import { StatusBar } from '../src/workspace/status-bar.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const nothing = (): void => undefined

async function draw(asked: string[]) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () =>
    root?.render(
      <StatusBar
        git={{ repository: false, branch: null, files: [] }}
        showGit={nothing}
        terminal={nothing}
        daemon={{ name: 'Studio', open: () => void asked.push('daemon') }}
        settings={() => void asked.push('settings')}
        support={() => void asked.push('support')}
        work={{ item: null, show: nothing }}
      />,
    ),
  )
  return node
}

const sides = (node: HTMLElement) => [...node.querySelectorAll('footer > .st-side')]
const names = (side: Element | undefined) =>
  [...(side?.querySelectorAll('button') ?? [])].map((each) => each.getAttribute('aria-label'))

test('the cup and Settings open the foot, the computer stays on the right, by its name', async () => {
  const node = await draw([])
  const [start, end] = sides(node)
  expect(names(start).slice(0, 2)).toEqual(['Buy Us a Coffee', 'Settings'])
  expect(names(start)).not.toContain('Manage localixd')
  expect(names(end)).toContain('Studio')
  expect(node.textContent).not.toContain('localixd')
})

test('a press on the cup asks for the tip page, and the computer’s item still opens its place', async () => {
  const asked: string[] = []
  const node = await draw(asked)
  const [start, end] = sides(node)
  const cup = start?.querySelector<HTMLButtonElement>('[aria-label="Buy Us a Coffee"]')
  const daemon = end?.querySelector<HTMLButtonElement>('[aria-label="Studio"]')
  await act(async () => cup?.click())
  await act(async () => daemon?.click())
  expect(asked).toEqual(['support', 'daemon'])
  expect(cup?.title).toBe('Buy Us a Coffee')
})
