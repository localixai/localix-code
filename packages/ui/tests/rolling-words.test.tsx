/**
 * A button's words roll only when they change: the words it opens with stand still, and once they
 * change the new words are marked to rise into the line while the old are gone, one set of words
 * in the line at a time.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Button } from '../src/controls/button.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.happyDOM.close())

test('the first words stand; changed words roll in alone', async () => {
  document.body.innerHTML = ''
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<Button>Add</Button>))
  const words = () => Array.from(host.querySelectorAll('.lx-roll-word'))
  expect(words().map((word) => word.textContent)).toEqual(['Add'])
  expect(words()[0]?.hasAttribute('data-rolled')).toBe(false)

  await act(async () => root.render(<Button>Adding…</Button>))
  expect(words().map((word) => word.textContent)).toEqual(['Adding…'])
  expect(words()[0]?.hasAttribute('data-rolled')).toBe(true)
  expect(host.querySelector('button')?.textContent).toBe('Adding…')
  await act(async () => root.unmount())
})
