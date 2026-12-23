/**
 * The tip over the composer as a person meets it: one of the chat's own, and × hides them.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { SessionView } from '@localix-code/contracts'

import { ComposerSlot } from '../src/composer/composer-handle.tsx'
import type { ComposerHandle } from '../src/composer/composer-handle.tsx'
import { AlertLine } from '../src/dock/alert-line.tsx'
import { useTipAlert } from '../src/dock/tip-alert.ts'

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

const SESSION = { id: 's1', items: [], commands: [] } as unknown as SessionView

function Probe() {
  const alert = useTipAlert(SESSION, true)
  return alert ? <AlertLine alert={alert} /> : null
}

async function drawn() {
  const root = page.document.createElement('div') as unknown as Element
  page.document.body.append(root as never)
  const slot = { current: {} as unknown as ComposerHandle }
  await act(async () =>
    createRoot(root).render(
      <ComposerSlot slot={slot}>
        <Probe />
      </ComposerSlot>,
    ),
  )
  return { root }
}

const words = (root: Element) => root.querySelector('.lx-alert-words')?.textContent ?? ''

test('a chat says a tip of its own, and × hides it', async () => {
  const { root } = await drawn()
  expect(words(root)).not.toBe('')
  const hide = root.querySelector('button[aria-label="Hide"]') as unknown as HTMLButtonElement
  await act(async () => hide.click())
  expect(words(root)).toBe('')
})
