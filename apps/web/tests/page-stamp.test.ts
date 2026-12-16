/**
 * The page asks for its script and stylesheet by their digests (`page-stamp.ts`): a release is
 * another address, a file the page does not name stops the build, and nothing else of the page
 * changes.
 */
import { expect, test } from 'bun:test'

import { stampedPage } from '../src/host/page-stamp.ts'

const PAGE = [
  '<link rel="icon" type="image/png" href="./favicon.png" />',
  '<script type="module" crossorigin src="./index.js"></script>',
  '<link rel="stylesheet" crossorigin href="./index.css">',
].join('\n')

test('the script and the stylesheet are asked by their digests, the rest as it was', () => {
  const page = stampedPage(PAGE, { 'index.js': 'aa11', 'index.css': 'bb22' })
  expect(page).toContain('src="./index.js?v=aa11"')
  expect(page).toContain('href="./index.css?v=bb22"')
  expect(page).toContain('href="./favicon.png"')
})

test('another release is another address', () => {
  const one = stampedPage(PAGE, { 'index.js': 'aa11' })
  const two = stampedPage(PAGE, { 'index.js': 'cc33' })
  expect(one).not.toBe(two)
})

test('a file the page does not name stops the build', () => {
  expect(() => stampedPage(PAGE, { 'main.js': 'aa11' })).toThrow('./main.js')
})
