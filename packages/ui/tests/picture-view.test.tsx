/** A picture's press shows it large; how it moves and goes is `picture-view.e2e.test.ts`'s, in a
 *  browser that draws frames. */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { EnlargingPicture } from '../src/controls/picture-view.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(async () => page.happyDOM.close())

const SRC = 'data:image/png;base64,AAA'
const large = () => document.querySelector<HTMLElement>('.lx-picture-view')

async function drawn(linked = false) {
  const element = document.createElement('div')
  document.body.append(element)
  const root = createRoot(element)
  const picture = <EnlargingPicture src={SRC} alt="A graph" />
  await act(async () => root.render(linked ? <a href="https://example.com">{picture}</a> : picture))
  const small = element.querySelector('img')
  if (small === null) throw new Error('no picture')
  await act(async () => small.click())
  return { element, root }
}

test('a press shows it large, under its own name', async () => {
  const { root } = await drawn()
  expect(large()?.getAttribute('aria-label')).toBe('A graph')
  await act(async () => root.unmount())
})

test('a picture that is a link’s face stays the link’s', async () => {
  const { root } = await drawn(true)
  expect(large()).toBeNull()
  await act(async () => root.unmount())
})
