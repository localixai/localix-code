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

import { SlotsProvider } from '../src/slots.tsx'
import type { SignIn, SignInWay } from '../src/welcome/account.tsx'
import { isFlagName } from '@localix-code/contracts'

import { PRODUCTS, productFace } from '../src/welcome/products.ts'
import type { Product } from '../src/welcome/products.ts'
import { mountWelcome } from '../src/page/welcome-page.tsx'
import { shouldWelcome, welcomeFlag } from '../src/welcome/use-welcome.ts'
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
    MutationObserver: page.MutationObserver,
    // The places' row watches its size for its edges; the test page has no layout to watch.
    ResizeObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  })
})
afterAll(async () => {
  await page.happyDOM.close()
})

/** The welcome for `here`, and how many times it said it is done. */
async function drawn(
  here: Product,
  signIn?: SignIn,
): Promise<{ root: Element; done: () => number }> {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  let done = 0
  await act(async () => {
    createRoot(root as unknown as Element).render(
      <SlotsProvider value={signIn === undefined ? {} : { signIn }}>
        <Welcome here={here} done={() => (done += 1)} />
      </SlotsProvider>,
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

test('every product has its own first step and a card in the second', () => {
  for (const product of PRODUCTS) {
    const face = productFace(product)
    expect(face.here.title.length).toBeGreaterThan(0)
    expect(face.here.lead.length).toBeGreaterThan(0)
  }
  expect(new Set(PRODUCTS.map((product) => productFace(product).here.title)).size).toBe(4)
})

test('the first step says what this place does, the second shows all four', async () => {
  const { root } = await drawn('chrome')
  expect(root.querySelector('h1')?.textContent).toBe(productFace('chrome').here.title)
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
  expect(new Set(PRODUCTS.map(welcomeFlag)).size).toBe(PRODUCTS.length)
  for (const product of PRODUCTS) expect(isFlagName(welcomeFlag(product))).toBe(true)
})

test('a host that shows the welcome over its whole window never shows it in a chat', () => {
  expect(shouldWelcome('desktop', 'ready', unseen, true)).toBe(false)
  expect(shouldWelcome('desktop', 'ready', unseen, false)).toBe(true)
})

test('a page of its own draws the welcome alone and says when it is done', async () => {
  const root = page.document.createElement('div')
  page.document.body.append(root)
  let done = 0
  await act(async () => {
    mountWelcome(root as unknown as HTMLElement, { here: 'desktop' }, () => (done += 1))
  })
  const drawnRoot = root as unknown as Element
  expect(drawnRoot.querySelector('.lx-app .lx-welcome')).not.toBeNull()
  expect(drawnRoot.querySelector('h1')?.textContent).toBe(productFace('desktop').here.title)
  await press(drawnRoot, 'Skip')
  expect(done).toBe(1)
})

test('a host that offers an account opens on the ways to sign in, never asking for one', async () => {
  const started: SignInWay[] = []
  const signIn: SignIn = { ways: ['google', 'github'], start: (way) => started.push(way) }
  const { root, done } = await drawn('vscode', signIn)
  expect(root.querySelector('h1')?.textContent).toBe('Sign in to Localix')
  expect(root.querySelectorAll('.lx-welcome-mark').length).toBe(3)
  // The ways in their own order, each a card that starts it; no primary button asks for one.
  const ways = [...root.querySelectorAll('.lx-welcome-way')].map((way) => way.textContent)
  expect(ways).toEqual(['Continue with GitHub', 'Continue with Google'])
  await press(root, 'Continue with Google')
  expect(started).toEqual(['google'])
  expect(root.querySelector('.lx-button-ink')).toBeNull()
  // Not now goes on to the place's own step, and the rest of the welcome is as before.
  await press(root, 'Not now')
  expect(root.querySelector('h1')?.textContent).toBe(productFace('vscode').here.title)
  await press(root, 'Back')
  expect(root.querySelector('h1')?.textContent).toBe('Sign in to Localix')
  expect(done()).toBe(0)
})

test('a host that offers no account has no sign-in step', async () => {
  const { root } = await drawn('desktop')
  expect(root.querySelector('.lx-welcome-way')).toBeNull()
  expect(root.querySelectorAll('.lx-welcome-mark').length).toBe(2)
})

test('the foot keeps one width on every step, so the marks and buttons never move', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync(new URL('../src/styles/welcome.css', import.meta.url), 'utf8')
  expect(css).not.toMatch(/\.lx-welcome-foot\[data-step/)
  const { root } = await drawn('desktop')
  const foot = (): Element | null => root.querySelector('.lx-welcome-foot')
  expect(foot()?.hasAttribute('data-step')).toBe(false)
  await press(root, 'Next')
  expect(foot()?.hasAttribute('data-step')).toBe(false)
})
