/**
 * The tip over the composer as a person meets it: the chat's own when the host offers nothing;
 * what the host offers first while it stands, its action a link to its page; × hides that one,
 * and the chat's own comes back. Over a question of the agent's the chat says none of its own.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { HostTip, SessionView } from '@localix-code/contracts'

import { ComposerSlot } from '../src/composer/composer-handle.tsx'
import type { ComposerHandle } from '../src/composer/composer-handle.tsx'
import { AlertLine } from '../src/dock/alert-line.tsx'
import { useTipAlert } from '../src/dock/tip-alert.ts'
import { HostProvider } from '../src/host.tsx'
import type { Signal, UiHost } from '../src/host.tsx'
import { askHands, dropHandsAsk } from '../src/spot/hands-ask.ts'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    SVGElement: page.SVGElement,
    Element: page.Element,
    Node: page.Node,
    getComputedStyle: page.getComputedStyle.bind(page),
    requestAnimationFrame: page.requestAnimationFrame.bind(page),
    cancelAnimationFrame: page.cancelAnimationFrame.bind(page),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    MutationObserver: page.MutationObserver,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** A host that hands the page the signals sent; every other member does nothing. */
function listening() {
  const listeners = new Set<(signal: Signal) => void>()
  const idle = (): unknown =>
    new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
  const host = new Proxy(idle() as object, {
    get: (_target, key) =>
      key === 'listen'
        ? (listener: (signal: Signal) => void) => {
            listeners.add(listener)
            return () => listeners.delete(listener)
          }
        : idle(),
  }) as UiHost
  const send = (signal: Signal) => {
    for (const listener of listeners) listener(signal)
  }
  return { host, send }
}

const SESSION = { id: 's1', items: [], commands: [], asks: [] } as unknown as SessionView
const ASKED = { ...SESSION, asks: [{ kind: 'permission' }] } as unknown as SessionView

function Probe({ session }: { readonly session: SessionView }) {
  const alert = useTipAlert(session, true)
  return alert ? <AlertLine alert={alert} /> : null
}

const BEGUN = { ...SESSION, items: [{ kind: 'user', subagent: null }] } as unknown as SessionView

const CHROME: HostTip = {
  id: 'chrome',
  text: 'Agents use Chrome for web pages.',
  label: 'Install Localix Code for Chrome',
  url: 'https://localix.ai/code/chrome',
}

async function drawn(session = SESSION) {
  const fake = listening()
  const root = page.document.createElement('div') as unknown as Element
  page.document.body.append(root as never)
  const slot = { current: {} as unknown as ComposerHandle }
  await act(async () =>
    createRoot(root).render(
      <HostProvider value={fake.host}>
        <ComposerSlot slot={slot}>
          <Probe session={session} />
        </ComposerSlot>
      </HostProvider>,
    ),
  )
  return { root, send: (signal: Signal) => act(async () => fake.send(signal)) }
}

const words = (root: Element) => root.querySelector('.lx-alert-words')?.textContent ?? ''

test('with nothing offered by the host, the chat says a tip of its own', async () => {
  const { root } = await drawn()
  expect(words(root)).not.toBe('')
  expect(words(root)).not.toBe(CHROME.text)
})

test('while the agent asks, its question stands in the field’s place and no tip of the field’s over it', async () => {
  const { root, send } = await drawn(ASKED)
  expect(words(root)).toBe('')
  await send({ type: 'tips', tips: [CHROME] })
  expect(words(root)).toBe(CHROME.text)
})

test('once the chat has begun it says no tip of its own, and what the host offers still', async () => {
  const { root, send } = await drawn(BEGUN)
  expect(words(root)).toBe('')
  await send({ type: 'tips', tips: [CHROME] })
  expect(words(root)).toBe(CHROME.text)
})

test('a question of what the agent does in an app stands there too, and the tip comes back after it', async () => {
  const { root } = await drawn()
  await act(async () => void askHands(SESSION.id, 'Delete the note “Trip”?', 'Yes'))
  expect(words(root)).toBe('')
  await act(async () => dropHandsAsk(SESSION.id))
  expect(words(root)).not.toBe('')
})

test('what the host offers comes first, its action a link to its page', async () => {
  const { root, send } = await drawn()
  await send({ type: 'tips', tips: [CHROME] })
  expect(words(root)).toBe(CHROME.text)
  const link = root.querySelector('a')
  expect(link?.textContent).toBe(CHROME.label)
  expect(link?.getAttribute('href')).toBe(CHROME.url)
})

test('× hides the host’s tip, and the chat’s own comes back', async () => {
  const { root, send } = await drawn()
  await send({ type: 'tips', tips: [CHROME] })
  const hide = root.querySelector('button[aria-label="Hide"]') as unknown as HTMLButtonElement
  await act(async () => hide.click())
  expect(words(root)).not.toBe(CHROME.text)
  expect(words(root)).not.toBe('')
})

test('a tip the host no longer offers goes', async () => {
  const { root, send } = await drawn()
  await send({ type: 'tips', tips: [CHROME] })
  await send({ type: 'tips', tips: [] })
  expect(words(root)).not.toBe(CHROME.text)
})
