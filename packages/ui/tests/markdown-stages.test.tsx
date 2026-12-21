/**
 * What a model writes beyond plain Markdown reaches the chat drawn, not as its source: a formula
 * (`$…$`, `$$…$$`) as MathML, a folded `<details>` through flowdown's allow-list, and never a
 * script or a handler a reply carries. The stages load on first use; the test loads them first,
 * as a second reply finds them, and lets the page settle once.
 */
import { afterAll, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import { Markdown } from '../src/session/items/markdown.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
const frame = globalThis.requestAnimationFrame
const cancelFrame = globalThis.cancelAnimationFrame
// A settled reply asks no frame; the stream's pace only stops the one it never began.
globalThis.requestAnimationFrame = () => 0
globalThis.cancelAnimationFrame = () => undefined
afterAll(() => {
  globalThis.requestAnimationFrame = frame
  globalThis.cancelAnimationFrame = cancelFrame
  page.close()
})

const REPLY = [
  'The wait after attempt $n$ is $w_n = b \\cdot 2^n$.',
  '',
  '$$',
  '\\sum_{n=0}^{k-1} w_n \\le k \\cdot m',
  '$$',
  '',
  '<details>',
  '<summary>Test output</summary>',
  '',
  '12 pass',
  '',
  '</details>',
  '',
  '<img src="https://example.com/a.png" onerror="alert(1)"><script>alert(2)</script>',
].join('\n')

test('formulas and a folded section are drawn; a script and a handler are not', async () => {
  const node = document.body.appendChild(document.createElement('div'))
  const root = createRoot(node)
  await act(async () => root.render(<Markdown text={REPLY} />))
  // The stages, already loaded, are taken up as the first render's promises settle.
  await act(async () => {
    await import('@localix-ai/flowdown/math')
    await import('@localix-ai/flowdown/html')
  })
  expect(node.querySelectorAll('math').length).toBe(3)
  expect(node.querySelector('.fd-math-display')).not.toBeNull()
  expect(node.textContent).not.toContain('$n$')
  expect(node.querySelector('details summary')?.textContent).toBe('Test output')
  expect(node.querySelector('script')).toBeNull()
  expect(node.querySelector('[onerror]')).toBeNull()
  await act(async () => root.unmount())
  node.remove()
})
