/**
 * The model picker's geometry and labels: its place is fixed from the trigger, the composer and
 * the page (clamped inside, never taller than the room above); a harness without a mark gets its
 * initials.
 */
import { expect, test } from 'bun:test'

import { panelPlace } from '../src/composer/model/panel-place.ts'
import { monogram } from '../src/lib/monogram.ts'

const box = (left: number, right: number, top = 0) => ({ left, right, top })

test('the picker lines up with the composer, inside the page, at most 320 by 440', () => {
  const page = box(0, 374)
  const place = panelPlace({
    trigger: box(120, 260, 780),
    composer: box(12, 362, 700),
    page,
    pageHeight: 843,
  })
  // Left is relative to the trigger: the composer's left edge, 12px into the page.
  expect(place).toEqual({ left: 12 - 120, width: 320, height: 440 })
})

test('on a touch screen the picker is as wide as the composer and up to 3/4 of the page high', () => {
  const place = panelPlace({
    trigger: box(120, 260, 780),
    composer: box(12, 400, 700),
    page: box(0, 412),
    pageHeight: 915,
    touch: true,
  })
  expect(place).toEqual({ left: 12 - 120, width: 388, height: 686 })
})

test('a narrow page takes its width less the margins; a short page or little room, less height', () => {
  const narrow = panelPlace({
    trigger: box(100, 200, 700),
    composer: box(4, 296, 650),
    page: box(0, 300),
    pageHeight: 760,
  })
  expect(narrow).toEqual({ left: 8 - 100, width: 284, height: 440 })
  const short = panelPlace({
    trigger: box(100, 200, 300),
    composer: box(10, 360, 250),
    page: box(0, 374),
    pageHeight: 500,
  })
  expect(short.height).toBe(286)
  // A composer further right than the panel can go is clamped to the page's right margin.
  const right = panelPlace({
    trigger: box(500, 600, 780),
    composer: box(600, 900, 700),
    page: box(0, 800),
    pageHeight: 900,
  })
  expect(right.left + 500).toBe(800 - 8 - 320)
})

test('a harness without a mark is drawn with its initials', () => {
  expect(monogram('OpenCode')).toBe('O')
  expect(monogram('Gemini CLI')).toBe('GC')
  expect(monogram('claude-code')).toBe('CC')
  expect(monogram('  ')).toBe('?')
})
