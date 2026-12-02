/**
 * Harness icons tinted for the native picker: every painted fill and stroke takes the colour,
 * `none` stays, and a root with no fill gets one so default-black shapes follow.
 */
import { expect, test } from 'bun:test'

import { tintSvg } from '../src/pick/tint-svg.ts'

test('paints fills and strokes, keeps none', () => {
  const svg = '<svg viewBox="0 0 1 1"><path fill="#D97757" stroke="none" d="M0"/></svg>'
  expect(tintSvg(svg, '#C5C5C5')).toBe(
    '<svg viewBox="0 0 1 1" fill="#C5C5C5"><path fill="#C5C5C5" stroke="none" d="M0"/></svg>',
  )
})

test('paints style properties and currentColor', () => {
  const svg = '<svg fill="currentColor"><g style="fill: black; stroke:red"/></svg>'
  expect(tintSvg(svg, '#424242')).toBe(
    '<svg fill="#424242"><g style="fill:#424242; stroke:#424242"/></svg>',
  )
})

test('gives a root without a fill the colour', () => {
  expect(tintSvg('<svg><path d="M0"/></svg>', '#C5C5C5')).toBe(
    '<svg fill="#C5C5C5"><path d="M0"/></svg>',
  )
})
