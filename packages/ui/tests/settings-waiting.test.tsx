/**
 * A page of Settings whose rows are the machine's (Agents, Plan Usage) waits for them while the
 * machine is reached, and the Localix Account's page while the account is read: its rows'
 * places as skeletons, never an answer said too soon ("No agent reports plan usage."). Once the
 * machine answered, or once it is down, each page says what it has.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Phase, ViewState } from '@localix-code/contracts'
import { NO_ACCOUNT } from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { SectionBody, sectionWaits, SettingsWaiting } from '../src/home/settings-waiting.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())

const at = (phase: Phase, account = NO_ACCOUNT): ViewState => ({
  ...EMPTY_STATE,
  connection: { ...EMPTY_STATE.connection, phase },
  account,
})

test('the machine’s pages wait until it answered, the account’s until it is read', () => {
  expect(sectionWaits('usage', at('starting'), false)).toBe(true)
  expect(sectionWaits('agents', at('starting'), false)).toBe(true)
  expect(sectionWaits('usage', at('ready'), true)).toBe(false)
  // Answered once and dropped: what was read stays, said as it is.
  expect(sectionWaits('usage', at('starting'), true)).toBe(false)
  expect(sectionWaits('account', at('starting'), false)).toBe(true)
  expect(sectionWaits('account', at('ready', { ...NO_ACCOUNT }), true)).toBe(false)
  // Pages of the app itself never wait, and a machine that is down waits for nothing.
  expect(sectionWaits('appearance', at('starting'), false)).toBe(false)
  expect(sectionWaits('usage', at('missing'), false)).toBe(false)
})

test('the waiting page is the section’s own rows, each a skeleton, and says nothing', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  await act(async () => createRoot(node).render(<SettingsWaiting />))
  expect(node.querySelectorAll('.lx-settings-row')).toHaveLength(3)
  expect(node.querySelectorAll('.lx-settings-row .lx-skeleton')).toHaveLength(9)
  expect(node.textContent).toBe('')
  expect(node.querySelector('[aria-busy="true"]')).not.toBeNull()
})

/** A section's page with one row of words, waiting or not. */
const section = (waits: boolean) => (
  <SectionBody waits={waits}>
    <p>Codex</p>
  </SectionBody>
)

test('what the rows wait for fades in where they stood; a page here at once is drawn at once', async () => {
  const node = document.createElement('div')
  document.body.append(node)
  const root = createRoot(node)
  await act(async () => root.render(section(true)))
  expect(node.textContent).toBe('')
  await act(async () => root.render(section(false)))
  expect(node.querySelector('.lx-arrive')?.textContent).toBe('Codex')
  const ready = document.createElement('div')
  document.body.append(ready)
  await act(async () => createRoot(ready).render(section(false)))
  expect(ready.querySelector('.lx-arrive')).toBeNull()
  expect(ready.textContent).toBe('Codex')
})

test("a section's groups stand in one body that spaces them, waited for or drawn at once", async () => {
  for (const waited of [true, false]) {
    const node = document.createElement('div')
    document.body.append(node)
    const root = createRoot(node)
    if (waited) await act(async () => root.render(section(true)))
    await act(async () => root.render(section(false)))
    expect(node.querySelector('.lx-settings-body')?.textContent).toBe('Codex')
  }
})
