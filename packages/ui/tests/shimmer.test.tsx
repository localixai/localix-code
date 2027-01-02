/**
 * The shimmer paints nothing: its band and the band's text move by `transform` alone (TERM-152:
 * ~34 ms a second on a phone before). It and every turning ring go by steps, so the window is not
 * drawn anew at the screen's own rate while an agent works (TERM-195). The words are in the page
 * once; the band draws them again from `data-text`.
 */
import { expect, test } from 'bun:test'
import { readFileSync, readdirSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'

import { ShimmerText } from '../src/motion/shimmer-text.tsx'

const styles = new URL('../src/styles/', import.meta.url)
const sheet = readFileSync(new URL('motion.css', styles), 'utf8')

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

/** Every `animation` that never ends, in all of the ui's sheets, at the paces of a turn and the band. */
function loops(): string[] {
  return readdirSync(styles)
    .filter((name) => name.endsWith('.css'))
    .flatMap((name) => readFileSync(new URL(name, styles), 'utf8').match(/animation:[^;]+;/g) ?? [])
    .filter((rule) => /\binfinite\b/.test(rule) && /--lx-loop-(turn|band)\b/.test(rule))
}

test('what turns or sweeps while work goes on moves by steps, never at the pace of the screen', () => {
  const found = loops()
  expect(found.length).toBeGreaterThan(0)
  // The shelf's ring is alone where it is, and turns whole, as one layer.
  const alone = found.filter((rule) => rule.includes('--lx-steps-turn-alone'))
  expect(alone).toEqual([
    'animation: lx-turn var(--lx-loop-turn) var(--lx-steps-turn-alone) infinite;',
  ])
  for (const rule of found.filter((each) => !alone.includes(each))) {
    const pace = /--lx-loop-(turn|band)\b/.exec(rule)?.[1]
    expect(rule).toContain(`var(--lx-loop-${pace}) var(--lx-steps-${pace}) infinite`)
  }
})

test('the steps are the kit’s, and a second holds at most twenty of them', () => {
  const tokens = readFileSync(
    new URL('../../ui-kit/src/styles/tokens.css', import.meta.url),
    'utf8',
  )
  for (const pace of ['turn', 'band']) {
    const seconds = Number(new RegExp(`--lx-loop-${pace}: ([\\d.]+)s;`).exec(tokens)?.[1])
    const steps = Number(new RegExp(`--lx-steps-${pace}: steps\\((\\d+)\\);`).exec(tokens)?.[1])
    expect(steps / seconds).toBeLessThanOrEqual(20)
    expect(steps / seconds).toBeGreaterThanOrEqual(10)
  }
})

test('the words are in the page once, and the band is hidden from assistive tools', () => {
  const html = renderToStaticMarkup(<ShimmerText>Working</ShimmerText>)
  expect(html.match(/Working/g)?.length).toBe(2)
  expect(html).toContain('aria-hidden="true" data-text="Working"')
  expect(html.replace(/data-text="Working"/, '').match(/Working/g)?.length).toBe(1)
})
