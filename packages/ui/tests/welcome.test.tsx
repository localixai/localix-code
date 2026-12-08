/**
 * The welcome a product shows once after it first reaches localixd: what this place does, then
 * the four places Localix Code is in, this one marked and the others a link to where to get it,
 * with Back, Skip and Escape where a person expects them. The same steps in every
 * product; only the words of the first and the mark of the second follow where it is shown.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { PRODUCTS, productFace } from '../src/welcome/products.ts'
import type { Product } from '../src/welcome/products.ts'
import { shouldWelcome, WELCOME_FLAG } from '../src/welcome/use-welcome.ts'
import { Welcome } from '../src/welcome/welcome.tsx'

const page = new Window()

beforeAll(() => {
  Object.assign(globalThis, {
    window: page,
    document: page.document,
    HTMLElement: page.HTMLElement,
    Element: page.Element,
    Node: page.Node,
    KeyboardEvent: page.KeyboardEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** The welcome for `here`, and how many times it said it is done. */
async function drawn(here: Product): Promise<{ root: Element; done: () => number }> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  let done = 0
  await act(async () => {
    createRoot(root as unknown as Element).render(<Welcome here={here} done={() => (done += 1)} />)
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

test('every product has its own first step and a card in the second', () => {
  for (const product of PRODUCTS) {
    const face = productFace(product)
    expect(face.here.title.length).toBeGreaterThan(0)
    expect(face.here.points.length).toBe(3)
  }
  expect(new Set(PRODUCTS.map((product) => productFace(product).here.title)).size).toBe(4)
})

test('the first step says what this place does, the second shows all four', async () => {
  const { root } = await drawn('chrome')
  expect(root.querySelector('h1')?.textContent).toBe(productFace('chrome').here.title)
  expect(root.querySelector('[aria-current="step"]')?.textContent).toContain('1')
  await press(root, 'Next')
  const cards = [...root.querySelectorAll('.lx-welcome-card')]
  expect(cards.map((card) => card.getAttribute('data-product'))).toEqual([...PRODUCTS])
  const mine = root.querySelector('[data-product="chrome"]')
  expect(mine?.getAttribute('data-here')).toBe('true')
  expect(mine?.querySelector('a')).toBeNull()
  expect(mine?.textContent).toContain('You’re here')
  for (const product of PRODUCTS.filter((each) => each !== 'chrome')) {
    const card = root.querySelector(`[data-product="${product}"]`)
    expect(card?.querySelector('a')?.getAttribute('href')).toBe(productFace(product).url)
  }
})

test('Back returns, Start and Skip finish, Escape skips', async () => {
  const stepped = await drawn('vscode')
  await press(stepped.root, 'Next')
  await press(stepped.root, 'Back')
  expect(stepped.root.querySelector('h1')?.textContent).toBe(productFace('vscode').here.title)
  await press(stepped.root, 'Next')
  await press(stepped.root, 'Start')
  expect(stepped.done()).toBe(1)

  const skipped = await drawn('mobile')
  await press(skipped.root, 'Skip')
  expect(skipped.done()).toBe(1)

  const escaped = await drawn('desktop')
  await act(async () => {
    const welcome = escaped.root.querySelector('.lx-welcome')
    welcome?.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(escaped.done()).toBe(1)
})

const unseen = (): boolean => false
const seen = (key: string): boolean => key === WELCOME_FLAG

test('it shows once, only where the host named its product and localixd answered', () => {
  expect(shouldWelcome('vscode', 'ready', unseen)).toBe(true)
  expect(shouldWelcome('vscode', 'ready', seen)).toBe(false)
  expect(shouldWelcome('vscode', 'missing', unseen)).toBe(false)
  expect(shouldWelcome('vscode', 'starting', unseen)).toBe(false)
  expect(shouldWelcome(undefined, 'ready', unseen)).toBe(false)
})
