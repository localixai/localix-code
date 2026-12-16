/**
 * What an app adds to Settings, as a person uses it: its update's row with the one action that
 * fits, pressed; About's links opened outside the app; the open-source programs it carries; the
 * app's version said once; and nothing of these where the build takes no updates or carries
 * nothing.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { AppUpdates, AppUpdateState } from '../src/home/app-updates.ts'
import type { AppSettings } from '../src/home/settings-app.tsx'
import { AppSections } from '../src/home/settings-app.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

let root: Root | null = null
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.innerHTML = ''
})

const AVAILABLE: AppUpdateState = {
  version: '0.1.0',
  app: { state: 'available', to: '0.2.0', size: 41e6, urgent: false },
  auto: true,
  checking: false,
  checked: null,
  error: null,
  signed: true,
  finish: 'installer',
}

function updates(state: AppUpdateState, asked: string[]): AppUpdates {
  return {
    subscribe: () => () => undefined,
    snapshot: () => state,
    check: async () => void asked.push('check'),
    updateApp: async () => void asked.push('update'),
    setAuto: async (on) => void asked.push(`auto ${on}`),
  }
}

async function draw(app: AppSettings) {
  const node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
  await act(async () => root?.render(<AppSections app={app} />))
  return node
}

/** The button with `words` in the row that says `row`. */
const button = (node: HTMLElement, words: string, row: string) =>
  [...node.querySelectorAll('button')].find(
    (each) =>
      each.textContent === words &&
      each.closest('.lx-settings-row')?.textContent?.includes(row) === true,
  )

test('an update offers Update, and About opens where the app and the lab live', async () => {
  const asked: string[] = []
  const opened: string[] = []
  const node = await draw({
    version: '0.1.0',
    updates: updates(AVAILABLE, asked),
    haptics: true,
    open: (url) => void opened.push(url),
  })
  expect(node.textContent).toContain('Localix Code 0.1.0')
  expect(node.textContent).toContain('0.2.0 is out · 41 MB')
  await act(async () => button(node, 'Update', 'Localix Code 0.1.0')?.click())
  expect(asked).toEqual(['update'])
  await act(async () => button(node, 'Open', 'Buy Us a Coffee')?.click())
  expect(opened).toEqual(['https://buymeacoffee.com/localix'])
})

test('the version is said once: by the update’s row where the app takes updates', async () => {
  const node = await draw({
    version: '0.1.0',
    updates: updates({ ...AVAILABLE, app: { state: 'current' } }, []),
    haptics: true,
    open: () => undefined,
  })
  expect(node.textContent).toContain('Localix Code 0.1.0')
  expect(node.textContent?.split('0.1.0')).toHaveLength(2)
})

test('a build that takes no updates shows no Updates', async () => {
  const node = await draw({
    version: '0.1.0',
    updates: null,
    haptics: false,
    open: () => undefined,
  })
  // Settings titles the section About; of what the app adds, no Updates stands in it.
  const titles = [...node.querySelectorAll('h2, h3')].map((each) => each.textContent)
  expect(titles).toEqual([])
  expect(node.textContent).toContain('Version 0.1.0')
})

test('an app with no servers shows no servers’ setting, and Restart finishes a ready update', async () => {
  const asked: string[] = []
  const ready: AppUpdateState = {
    ...AVAILABLE,
    app: { state: 'ready', to: '0.2.0' },
    auto: null,
    finish: 'restart',
  }
  const node = await draw({
    version: '0.1.0',
    updates: updates(ready, asked),
    haptics: false,
    open: () => undefined,
  })
  expect(node.textContent).toContain('0.2.0 is ready · restart to install it')
  expect(node.textContent).not.toContain('Update servers automatically')
  await act(async () => button(node, 'Restart', 'Localix Code 0.1.0')?.click())
  expect(asked).toEqual(['update'])
})
