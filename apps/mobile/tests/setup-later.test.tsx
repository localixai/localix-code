/**
 * Skip on the first screen: it keeps that choice and opens the app with no server, which says so
 * where a connection would fail and adds one from its Settings; the question is not asked again.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Local } from '../src/local.ts'
import { Setup } from '../src/setup.tsx'
import { choosePlace, choseLater } from '../src/setup-later.ts'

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
    // The form's row of agents measures its edges; the test page has nothing to measure.
    ResizeObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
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

test('Skip keeps the choice and opens the app with no server', async () => {
  localStorage.clear()
  let reloaded = 0
  Object.assign(globalThis, { location: { reload: () => (reloaded += 1) } })
  const host = await drawn()
  await act(async () => button(host, 'Skip for now').click())
  expect(choseLater(localStorage)).toBe(true)
  expect(reloaded).toBe(1)
})

test('a place chosen in the chat with no server opens its step once, with the choice behind Back', async () => {
  localStorage.clear()
  localStorage.setItem('setup.later', '1')
  choosePlace(localStorage, 'form')
  expect(choseLater(localStorage)).toBe(false)
  const host = await drawn()
  expect(host.textContent).toContain('Enter the details')
  expect(window.history.state).toEqual({ setup: 'form' })
  expect(localStorage.getItem('setup.place')).toBeNull()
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
