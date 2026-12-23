/**
 * The places' pictures share one geometry: each picture's box is its frame and half its stroke,
 * so every picture of a size is as tall as the others and starts at its box's left edge (the
 * phone narrow, the windows wide), and the size is the picture's own class, not a place's.
 */
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { ProductPicture } from '../src/welcome/pictures.tsx'
import { PRODUCTS } from '../src/welcome/products.ts'

const numbers = (text: string): number[] => text.trim().split(/\s+/).map(Number)

/** The picture's box, and its first frame's rectangle, read from its markup. */
function drawn(markup: string): { box: number[]; frame: number[] } {
  const box = numbers(/viewBox="([^"]+)"/.exec(markup)?.[1] ?? '')
  const rect =
    /<rect class="lx-pic-frame" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(
      markup,
    )
  return { box, frame: rect ? rect.slice(1).map(Number) : [] }
}

test('every picture hugs its frame, and all of them are one height', () => {
  const heights = new Set<number>()
  for (const product of PRODUCTS) {
    const { box, frame } = drawn(
      renderToStaticMarkup(<ProductPicture product={product} size="thumb" />),
    )
    const [bx = 0, by = 0, bw = 0, bh = 0] = box
    const [fx = 0, fy = 0, fw = 0, fh = 0] = frame
    expect([fx - bx, fy - by, bw - fw, bh - fh]).toEqual([2, 2, 4, 4])
    heights.add(bh)
  }
  expect([...heights]).toEqual([112])
})

test('a picture is drawn at its size, by its own class', () => {
  const hero = renderToStaticMarkup(<ProductPicture product="mobile" size="hero" live />)
  expect(hero).toContain('class="lx-pic lx-pic-hero lx-pic-live"')
  const thumb = renderToStaticMarkup(<ProductPicture product="desktop" size="thumb" />)
  expect(thumb).toContain('class="lx-pic lx-pic-thumb"')
})
