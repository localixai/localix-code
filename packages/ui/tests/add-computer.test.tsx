/**
 * Add Your Computer (TERM-150): an account with no computer, or whose computers are all gone,
 * says what a computer is for in one sentence, offers the Mac app first and Localix Code for VS
 * Code second, and keeps the command line for a server under a disclosure, closed at first, each
 * of its three lines copyable. No daemon's name anywhere but there.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { AddComputer } from '../src/first-run/add-computer.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

async function drawn() {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(<AddComputer />)
  })
  return root as unknown as HTMLElement
}

test('one sentence, the Mac app first and VS Code second, each a link to its place', async () => {
  const root = await drawn()
  expect(root.querySelector('h1')?.textContent).toBe('Add Your Computer')
  const lead = root.querySelector('.lx-first-lead')?.textContent ?? ''
  expect(lead).not.toContain('localixd')
  const links = [...root.querySelectorAll('a')].map((link) => [
    link.textContent,
    link.getAttribute('href'),
  ])
  expect(links).toEqual([
    ['Download for Mac', 'https://localix.ai/code/'],
    [
      'Localix Code for VS Code',
      'https://marketplace.visualstudio.com/items?itemName=localix.localix-code',
    ],
  ])
})

test('the command line waits under Without the App, closed at first, each line copyable', async () => {
  const root = await drawn()
  const more = root.querySelector('details')
  expect(more?.querySelector('summary')?.textContent).toBe('Without the App')
  expect(more?.hasAttribute('open')).toBe(false)
  const lines = [...(more?.querySelectorAll('code') ?? [])].map((code) => code.textContent)
  expect(lines).toEqual([
    'curl -fsSL https://dl.localix.ai/install.sh | sh',
    'localixd login',
    'localixd remote on',
  ])
  expect(more?.querySelectorAll('button[aria-label^="Copy"]').length).toBe(3)
  // The daemon is named under the disclosure alone.
  const outside = (root.textContent ?? '').replace(more?.textContent ?? '', '')
  expect(outside).not.toContain('localixd')
})
