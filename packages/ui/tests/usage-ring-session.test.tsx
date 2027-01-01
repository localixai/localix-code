/**
 * One ring by Send for all usage: pointed at, it shows this chat (never a plan window: the two
 * used to read the same "74%"); pressed, it opens the usage panel with every agent's plan. It
 * draws no figure beside itself, and it is there in a chat with nothing used yet, as the way to
 * the plan (its page of Settings is held by `plan-usage.test.tsx`).
 */
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { createRoot } from 'react-dom/client'

import type { UsageView } from '@localix-code/contracts'

import { UsageRing } from '../src/composer/usage-ring.tsx'
import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'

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
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** What a test drew, taken down after it, cards and all. */
const drawn: Root[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of drawn.splice(0)) root.unmount()
  })
  page.document.body.innerHTML = ''
})

/** A part's words as a person reads or hears them: what is hidden from assistive tools (a
 *  rolling number's columns of digits) left out. */
interface Part {
  readonly textContent: string | null
  cloneNode: (deep: boolean) => unknown
  querySelectorAll: (selector: string) => ArrayLike<{ remove: () => void }>
}
function heard(node: Part | null | undefined): string {
  if (!node) return ''
  const copy = node.cloneNode(true) as Part
  for (const hidden of Array.from(copy.querySelectorAll('[aria-hidden="true"]'))) hidden.remove()
  return copy.textContent ?? ''
}

const idle = (): unknown =>
  new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })

async function render(node: React.ReactNode) {
  const element = page.document.createElement('div')
  page.document.body.appendChild(element)
  const root = createRoot(element as unknown as Element)
  drawn.push(root)
  await act(async () => {
    root.render(<HostProvider value={idle() as UiHost}>{node}</HostProvider>)
  })
  return element
}

async function openCard(element: { querySelector: (s: string) => unknown }) {
  await act(async () => (element.querySelector('.lx-usage-button') as HTMLButtonElement).click())
  return page.document.querySelector('[role="dialog"][aria-label="Usage"]')
}

test('there is no ring where there is little to say: nothing used, no context figure, under a half', async () => {
  const some: UsageView = {
    contextUsed: null,
    contextSize: null,
    cost: null,
    lastTurn: null,
    seen: null,
  }
  for (const usage of [null, some, { ...some, contextUsed: 49_000, contextSize: 100_000 }])
    expect((await render(<UsageRing usage={usage} />)).innerHTML).toBe('')
})

test('the ring with a context figure shows the context, and its card no plan', async () => {
  const usage: UsageView = {
    contextUsed: 60_000,
    contextSize: 100_000,
    cost: null,
    lastTurn: null,
    seen: null,
  }
  const element = await render(<UsageRing usage={usage} />)
  const button = element.querySelector('.lx-usage-button')
  expect(button?.textContent).toBe('')
  expect(button?.getAttribute('aria-label')).toBe('60% context used')
  const card = await openCard(element)
  expect(heard(card)).toContain('60% context used')
  expect(heard(card)).not.toContain('Weekly')
})
