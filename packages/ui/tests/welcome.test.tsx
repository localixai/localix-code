/**
 * The welcome a product shows once after it first reaches localixd: what this place does, then
 * the four places Localix Code is in, this one marked and the others a link to where to get it,
 * with Back, Skip and Escape where a person expects them. The same steps in every
 * product; only the words of the first and the mark of the second follow where it is shown.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { isFlagName } from '@localix-code/contracts'

import type { UiHost } from '../src/host.tsx'
import { HostProvider } from '../src/host.tsx'
import { hereStep, PRODUCTS, productFace, WELCOMED } from '../src/welcome/products.ts'
import type { Welcomed } from '../src/welcome/products.ts'
import { shouldWelcome, welcomeFlag } from '../src/welcome/use-welcome.ts'
import { Welcome } from '../src/welcome/welcome.tsx'
import { setSmallWindow, smallWindowOn } from '../src/small-window/switch.ts'
import { openPage } from './support/page.ts'
import { fakeSmallWindow } from './support/small-window.ts'

const page = openPage()

beforeAll(() => {
  // The places' row watches its size for its edges; the test page has no layout to watch.
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** The welcome for `here`, and how many times it said it is done. */
async function drawn(here: Welcomed): Promise<{ root: Element; done: () => number }> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  let done = 0
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <HostProvider value={{ post: () => undefined } as unknown as UiHost}>
        <Welcome here={here} done={() => (done += 1)} />
      </HostProvider>,
    )
  })
  return { root: root as unknown as Element, done: () => done }
}

const press = async (root: Element, name: string): Promise<void> => {
  const button = [...root.querySelectorAll('button')].find(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  )
  if (!button) throw new Error(`no button ${name}`)
  await act(async () => {
    button.click()
  })
}

test('every product that shows the welcome has its own first step, every place a card', () => {
  for (const here of WELCOMED) {
    expect(hereStep(here).title.length).toBeGreaterThan(0)
    expect(hereStep(here).lead.length).toBeGreaterThan(0)
  }
  expect(new Set(WELCOMED.map((here) => hereStep(here).title)).size).toBe(WELCOMED.length)
  for (const product of PRODUCTS) expect(productFace(product).url).toStartWith('https://')
})

test('the first step says what this place does, the second shows all four', async () => {
  const { root } = await drawn('chrome')
  expect(root.querySelector('h1')?.textContent).toBe(hereStep('chrome').title)
  expect(root.querySelector('[aria-current="step"]')?.textContent).toContain('1')
  await press(root, 'Next')
  const cards = [...root.querySelectorAll('.lx-welcome-card')]
  // This place first, so a narrow row that scrolls shows it at once; the rest in their order.
  expect(cards.map((card) => card.getAttribute('data-product'))).toEqual([
    'chrome',
    ...PRODUCTS.filter((each) => each !== 'chrome'),
  ])
  const mine = root.querySelector('[data-product="chrome"]')
  expect(mine?.getAttribute('data-here')).toBe('true')
  expect(mine?.querySelector('a')).toBeNull()
  expect(mine?.textContent).toContain('You’re here')
  for (const product of PRODUCTS.filter((each) => each !== 'chrome')) {
    const card = root.querySelector(`[data-product="${product}"]`)
    expect(card?.querySelector('a')?.getAttribute('href')).toBe(productFace(product).url)
  }
})

const returns = (root: Element) =>
  act(async () => {
    const event = new page.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    })
    root.querySelector('.lx-welcome')?.dispatchEvent(event as unknown as Event)
  })

test('Return is the way on, and the end at the last step', async () => {
  const { root, done } = await drawn('chrome')
  await returns(root)
  expect(root.querySelector('[aria-current="step"]')?.textContent).toContain('2')
  await returns(root)
  expect(done()).toBe(1)
})

test('where there is a small window a step says what it is, with its switch', async () => {
  const { port } = fakeSmallWindow()
  const stop = setSmallWindow(port)
  await act(async () => Promise.resolve())
  const { root } = await drawn('chrome')
  await press(root, 'Next')
  expect(root.querySelector('h1')?.textContent).toBe('Your Chats over Any App')
  const control = root.querySelector<HTMLElement>('[role="switch"]')
  expect(control?.getAttribute('aria-checked')).toBe('true')
  await act(async () => control?.click())
  expect(smallWindowOn()).toBe(false)
  stop()
})

test('Back returns, Start and Skip finish, Escape skips', async () => {
  const stepped = await drawn('vscode')
  await press(stepped.root, 'Next')
  await press(stepped.root, 'Back')
  expect(stepped.root.querySelector('h1')?.textContent).toBe(hereStep('vscode').title)
  await press(stepped.root, 'Next')
  await press(stepped.root, 'Start')
  expect(stepped.done()).toBe(1)

  const skipped = await drawn('chrome')
  await press(skipped.root, 'Skip')
  expect(skipped.done()).toBe(1)

  const escaped = await drawn('vscode')
  await act(async () => {
    const welcome = escaped.root.querySelector('.lx-welcome')
    welcome?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(escaped.done()).toBe(1)
})

const unseen = { on: false, known: true }
const seen = { on: true, known: true }
const unknown = { on: false, known: false }

test('it shows once, only where the host named its product and localixd answered', () => {
  expect(shouldWelcome('vscode', 'ready', unseen)).toBe(true)
  expect(shouldWelcome('vscode', 'ready', seen)).toBe(false)
  expect(shouldWelcome('vscode', 'missing', unseen)).toBe(false)
  expect(shouldWelcome('vscode', 'starting', unseen)).toBe(false)
  expect(shouldWelcome(undefined, 'ready', unseen)).toBe(false)
})

test('it waits for localixd to say whether it was seen, never shows on a guess', () => {
  expect(shouldWelcome('vscode', 'ready', unknown)).toBe(false)
})

test('each product keeps its own mark, a daemon key once prefixed', () => {
  expect(new Set(WELCOMED.map(welcomeFlag)).size).toBe(WELCOMED.length)
  for (const product of WELCOMED) expect(isFlagName(welcomeFlag(product))).toBe(true)
  expect(welcomeFlag('vscode')).toBe('welcome-seen.vscode')
})

test('the foot keeps one width on every step, so the marks and buttons never move', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../src/styles/welcome.css', import.meta.url), 'utf8')
  expect(css).not.toMatch(/\.lx-welcome-foot\[data-step/)
  const { root } = await drawn('vscode')
  const foot = (): Element | null => root.querySelector('.lx-welcome-foot')
  expect(foot()?.hasAttribute('data-step')).toBe(false)
  await press(root, 'Next')
  expect(foot()?.hasAttribute('data-step')).toBe(false)
})
