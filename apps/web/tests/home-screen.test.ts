/**
 * The page on an iPhone's Home Screen: under a translucent status bar iOS starts the page at the
 * top of the screen but keeps its height less the bar's, which leaves that much empty at the foot.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const index = readFileSync(join(import.meta.dir, '../app/index.html'), 'utf8')

test('the page starts under the status bar, so it reaches the foot of the screen', () => {
  const bar = /<meta name="apple-mobile-web-app-status-bar-style" content="([^"]*)"/.exec(index)
  expect(bar?.[1]).toBe('default')
})
