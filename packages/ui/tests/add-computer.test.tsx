/**
 * Add Your Computer (TERM-150): an account with no computer, or whose computers are all gone,
 * says what to do in one short sentence, offers the Mac app first (or Open Localix Code where it
 * is already here) and Localix Code for VS Code second, and keeps the command line for a server
 * under a disclosure, closed at first: one script, a row per line, one Copy. No daemon's name
 * anywhere but there.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { AddComputer } from '../src/first-run/add-computer.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

async function drawn(installed = false) {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  await act(async () => {
    createRoot(root as unknown as Element).render(<AddComputer installed={installed} />)
  })
  return root as unknown as HTMLElement
}

const linksOf = (root: HTMLElement) =>
  [...root.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')])

const VS_CODE = [
  'Localix Code for VS Code',
  'https://marketplace.visualstudio.com/items?itemName=localix.localix-code',
]

test('one sentence, the Mac app first and VS Code second, each a link to its place', async () => {
  const root = await drawn()
  expect(root.querySelector('h1')?.textContent).toBe('Add Your Computer')
  expect(root.querySelector('.lx-first-lead')?.textContent).not.toContain('localixd')
  expect(linksOf(root)).toEqual([['Download for Mac', 'https://localix.ai/code/'], VS_CODE])
})

test('the command line waits under Without the App, closed, as one script with one Copy', async () => {
  const root = await drawn()
  const more = root.querySelector('details')
  expect(more?.querySelector('summary')?.textContent).toBe('Without the App')
  expect(more?.hasAttribute('open')).toBe(false)
  const lines = [...(more?.querySelectorAll('.lx-first-script-line') ?? [])].map((line) =>
    line.textContent?.trim(),
  )
  expect(lines).toEqual([
    'curl -fsSL https://dl.localix.ai/install.sh | sh',
    'localixd login',
    'localixd remote on',
  ])
  expect(more?.querySelectorAll('button[aria-label^="Copy"]').length).toBe(1)
  // The daemon is named under the disclosure alone.
  const outside = (root.textContent ?? '').replace(more?.textContent ?? '', '')
  expect(outside).not.toContain('localixd')
})

test('when Localix Code is already on this computer, Open Localix Code leads', async () => {
  const root = await drawn(true)
  expect(linksOf(root)).toEqual([
    ['Open Localix Code', 'ai.localix.code://settings/remote'],
    VS_CODE,
  ])
})
