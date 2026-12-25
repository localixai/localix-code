/**
 * The quick actions over a terminal's screen, Latest and Fit: a press does its act and leaves the
 * keys with the terminal, as the find row's buttons and the phone's key bar do.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Intent } from '@localix-code/contracts'

import { TerminalFloating } from '../src/terminals/terminal-chrome.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

test('Latest and Fit act on a press and never take the keys from the terminal', async () => {
  const posted: Intent[] = []
  let refits = 0
  const node = document.body.appendChild(document.createElement('div'))
  const root = createRoot(node)
  await act(async () =>
    root.render(
      <TerminalFloating
        back
        mismatched
        post={(intent) => posted.push(intent)}
        refit={() => refits++}
      />,
    ),
  )
  const buttons = [...node.querySelectorAll('button')]
  expect(buttons).toHaveLength(2)
  for (const button of buttons) {
    // The browser moves the focus on a mouse's press unless the press is held back.
    const press = new page.MouseEvent('mousedown', { bubbles: true, cancelable: true })
    await act(async () => void button.dispatchEvent(press as unknown as Event))
    expect(press.defaultPrevented).toBe(true)
    await act(async () => button.click())
  }
  expect(posted).toEqual([{ type: 'term.scroll', by: null }])
  expect(refits).toBe(1)
  await act(async () => root.unmount())
})
