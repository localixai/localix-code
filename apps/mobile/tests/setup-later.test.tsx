/**
 * Skip on the first screen: it opens the page that says no server is here yet, with one way back
 * to the choice, and the app opens on that page again next time instead of asking at once.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Local } from '../src/local.ts'
import { Setup } from '../src/setup.tsx'
import { choseLater } from '../src/setup-later.ts'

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
    localStorage: page.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})

afterAll(async () => {
  await page.happyDOM.close()
})

/** A phone that can run servers and holds none. */
function noServers(): Local {
  const state = { servers: [] }
  return {
    snapshot: () => state,
    subscribe: () => () => undefined,
  } as unknown as Local
}

async function drawn(): Promise<HTMLElement> {
  const host = document.createElement('div')
  document.body.append(host)
  await act(async () => {
    createRoot(host).render(
      <Setup
        typed={{ port: '', token: '', folder: '' }}
        name=""
        done={() => undefined}
        local={noServers()}
        createLocal={async () => 'one'}
      />,
    )
  })
  return host
}

const button = (host: HTMLElement, words: string): HTMLButtonElement => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(words))
  if (found === undefined) throw new Error(`no button "${words}"`)
  return found
}

test('Skip opens the page that says no server is here yet, and keeps that choice', async () => {
  localStorage.clear()
  const host = await drawn()
  await act(async () => button(host, 'Skip for now').click())
  expect(host.textContent).toContain('No server yet')
  expect(choseLater(localStorage)).toBe(true)
})

test('after Skip the app opens on that page, and its one button leads back to the choice', async () => {
  localStorage.clear()
  localStorage.setItem('setup.later', '1')
  const host = await drawn()
  expect(host.textContent).toContain('No server yet')
  await act(async () => button(host, 'Choose where agents run').click())
  expect(host.textContent).toContain('On this phone')
  expect(host.textContent).toContain('On your computer')
})

test("the form's answer and its buttons stand together at the screen's foot: Connect never moves", async () => {
  localStorage.clear()
  const host = await drawn()
  await act(async () => button(host, 'On your computer').click())
  await act(async () => button(host, 'Connect').click())
  const foot = button(host, 'Connect').parentElement
  expect(foot?.classList.contains('setup-actions')).toBe(true)
  expect(foot?.querySelector('[role="alert"]')).not.toBeNull()
})
