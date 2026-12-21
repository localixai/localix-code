/**
 * The one way a thing that needs the Localix Account stands while the account is not signed in
 * (TERM-162): the thing is drawn as it is, out of reach (nothing in it takes a press), with one
 * line saying the account is needed and the account's own Sign In…; while a sign-in runs, the
 * line says so and offers nothing to press. Signed in, the thing alone, as it is.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { NeedsAccount } from '../src/home/needs-account.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

function draw(node: ReactNode) {
  const element = page.document.createElement('div')
  page.document.body.append(element)
  const root = createRoot(element as unknown as HTMLElement)
  act(() => root.render(node))
  return {
    element,
    press: (words: string) =>
      act(() =>
        Array.from(element.querySelectorAll('button'))
          .find((one) => one.textContent?.trim() === words)
          ?.click(),
      ),
    done: () => {
      act(() => root.unmount())
      element.remove()
    },
  }
}

/** Under a disabled fieldset, which a browser keeps from every press, key and focus (the test's
 *  document does not carry it down to `:disabled`). */
const outOfReach = (control: { readonly closest: (selector: string) => unknown } | null): boolean =>
  (control?.closest('fieldset') as { readonly disabled: boolean } | null)?.disabled === true

const WHY = 'Sign in to your Localix Account to see its computers.'

test('signed out: the thing is shown out of reach, with why and Sign In…', () => {
  const pressed: string[] = []
  const shown = draw(
    <NeedsAccount account="out" why={WHY} signIn={() => pressed.push('sign in')}>
      <button type="button" onClick={() => pressed.push('thing')}>
        Thing
      </button>
    </NeedsAccount>,
  )
  const thing = shown.element.querySelector('button')
  expect(thing?.textContent).toBe('Thing')
  expect(outOfReach(thing)).toBe(true)
  expect(shown.element.textContent).toContain(WHY)
  shown.press('Sign In…')
  expect(pressed).toEqual(['sign in'])
  shown.done()
})

test('while signing in: the line says so and offers nothing to press', () => {
  const shown = draw(
    <NeedsAccount account="signing" why={WHY} signIn={() => undefined}>
      <button type="button">Thing</button>
    </NeedsAccount>,
  )
  expect(shown.element.textContent).toContain('Signing in…')
  expect(shown.element.textContent).not.toContain('Sign In…')
  shown.done()
})

test('signed in: the thing alone, in reach', () => {
  const shown = draw(
    <NeedsAccount account="in" why={WHY} signIn={() => undefined}>
      <button type="button">Thing</button>
    </NeedsAccount>,
  )
  const thing = shown.element.querySelector('button')
  expect(outOfReach(thing)).toBe(false)
  expect(shown.element.textContent).toBe('Thing')
  shown.done()
})
