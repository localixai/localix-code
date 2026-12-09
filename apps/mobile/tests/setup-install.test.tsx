/**
 * The first server's install as the first screen shows it: it says that Ubuntu is put in place
 * inside the app, lets the person skip to the app while it goes on, and its one line of progress
 * keeps its height whatever the step says (one line each, cut at the end, never wrapped), so
 * nothing on the screen moves while the install runs.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Local } from '../src/local.ts'
import type { Job, LocalServer, Step } from '../src/local-wire.ts'
import { InstallStep } from '../src/setup-install.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    navigator: page.navigator,
    MutationObserver: page.MutationObserver,
    Event: page.Event,
    CustomEvent: page.CustomEvent,
    getComputedStyle: page.getComputedStyle.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})

afterAll(async () => {
  await page.happyDOM.close()
})

const step = (label: string, state: Step['state'], detail: string | null): Step => ({
  step: 'tools',
  agent: null,
  label,
  state,
  done: null,
  detail,
  why: null,
})

const serverWith = (job: Job): LocalServer =>
  ({
    id: 'one',
    name: 'This phone',
    agents: [],
    port: null,
    phase: 'installing',
    why: null,
    job,
    installed: false,
  }) as unknown as LocalServer

/** A phone's servers that hold `server` alone, as the shell would tell them. */
function localWith(server: LocalServer): Local {
  const state = { servers: [server] }
  return {
    subscribe: () => () => undefined,
    snapshot: () => state,
    start: async () => undefined,
  } as unknown as Local
}

async function drawn(server: LocalServer): Promise<{ root: Element; opened: LocalServer[] }> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  const opened: LocalServer[] = []
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <InstallStep local={localWith(server)} id="one" ready={(each) => opened.push(each)} />,
    )
  })
  return { root: root as unknown as Element, opened }
}

test('it says Ubuntu is being put in place inside the app', async () => {
  const { root } = await drawn(
    serverWith({ steps: [step('System tools', 'running', null)], share: 0.1 }),
  )
  expect(root.querySelector('h1')?.textContent).toContain('Ubuntu')
  root.remove()
})

test('Skip for now opens the app while the install goes on', async () => {
  const server = serverWith({ steps: [step('System tools', 'running', null)], share: 0.1 })
  const { root, opened } = await drawn(server)
  const skip = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Skip for now')
  expect(skip).toBeDefined()
  await act(async () => {
    skip?.click()
  })
  expect(opened).toEqual([server])
  root.remove()
})

test('the line of progress keeps its second line when the step says nothing yet', async () => {
  const { root } = await drawn(
    serverWith({ steps: [step('System tools', 'running', null)], share: 0 }),
  )
  expect(root.querySelectorAll('.phone-status-said')).toHaveLength(1)
  root.remove()
})

test('what a running step says is one line, cut at its end, never wrapped', () => {
  const css = readFileSync(new URL('../src/local.css', import.meta.url), 'utf8')
  const rule = (name: string): string => css.split(`${name} {`)[1]?.split('}')[0] ?? ''
  for (const name of ['.phone-status-title', '.phone-status-said', '.phone-step-said']) {
    expect(rule(name)).toContain('white-space: nowrap')
    expect(rule(name)).toContain('text-overflow: ellipsis')
    expect(rule(name)).not.toContain('overflow-wrap: anywhere')
  }
})

test('a tap on the line opens the steps in a sheet: nothing on the page grows or moves', async () => {
  const { root } = await drawn(
    serverWith({
      steps: [step('Ubuntu 24.04', 'done', null), step('System tools', 'running', 'Get:2 http')],
      share: 0.19,
    }),
  )
  const line = root.querySelector('.phone-status') as unknown as HTMLButtonElement
  await act(async () => {
    line.click()
  })
  expect(root.querySelector('ol')).toBeNull()
  expect(line.getAttribute('aria-expanded')).toBe('true')
  root.remove()
})
