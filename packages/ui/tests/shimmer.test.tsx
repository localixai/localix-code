/**
 * The shimmer runs on the compositor: its band and the band's text move by `transform` alone, so
 * an idle page paints nothing for it each frame (TERM-152: ~34 ms a second on a phone before). The
 * words are in the page once; the band draws them again from `data-text`.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'

import { ShimmerText } from '../src/motion/shimmer-text.tsx'

const sheet = readFileSync(new URL('../src/styles/motion.css', import.meta.url), 'utf8')

/** The declarations of `@keyframes name`. */
function keyframes(name: string): string {
  const at = sheet.indexOf(`@keyframes ${name} {`)
  expect(at).toBeGreaterThan(-1)
  let depth = 0
  for (let i = sheet.indexOf('{', at); i < sheet.length; i += 1) {
    if (sheet[i] === '{') depth += 1
    if (sheet[i] === '}') depth -= 1
    if (depth === 0) return sheet.slice(at, i)
  }
  return ''
}

test('the band and its words move by transform alone', () => {
  for (const name of ['lx-band', 'lx-band-back']) {
    const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1])
    expect(new Set(props)).toEqual(new Set(['transform']))
  }
  expect(sheet).not.toContain('background-clip: text')
})

test('the words are in the page once, and the band is hidden from assistive tools', () => {
  const html = renderToStaticMarkup(<ShimmerText>Working</ShimmerText>)
  expect(html.match(/Working/g)?.length).toBe(2)
  expect(html).toContain('aria-hidden="true" data-text="Working"')
  expect(html.replace(/data-text="Working"/, '').match(/Working/g)?.length).toBe(1)
})
