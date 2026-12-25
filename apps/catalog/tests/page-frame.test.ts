/**
 * A frame of a web page reaches the state it is named by: the menu's rows, which may be checked, are
 * found and pressed, and so is the address. A frame that finds no control it presses stays at the state
 * before, and its picture alone does not say so.
 */
import { afterAll, expect, test } from 'bun:test'

import { openPage } from '../../../packages/ui/tests/support/page.ts'
import { until } from '../../../packages/ui/tests/support/until.ts'

const real = {
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  matchMedia: globalThis.matchMedia,
}
const page = openPage()
// Without the engine's own animations, which this page cancels loudly, motion moves by itself.
Reflect.deleteProperty(page.Element.prototype, 'animate')
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  matchMedia: page.matchMedia.bind(page),
  // The frame draws and presses by itself, as in a browser.
  IS_REACT_ACT_ENVIRONMENT: false,
})
afterAll(() => {
  Object.assign(globalThis, real)
  page.close()
})

test.each(['sized', 'address-edited'])('the frame %s finds all it presses', async (name) => {
  const { drawPage } = await import('../src/page-frame.tsx')
  const root = document.createElement('div')
  document.body.append(root)
  const { dataset } = document.documentElement
  delete dataset['pressed']
  drawPage(root, name)
  const ended = () => dataset['pressed'] !== undefined || dataset['unpressed'] !== undefined
  await until(ended, 'the frame')
  expect(dataset['unpressed']).toBeUndefined()
})
