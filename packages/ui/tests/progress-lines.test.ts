/**
 * What an install says while it runs (localixd being set up, an agent being added) changes many
 * times a second: one line cut at its end, so nothing around it moves as the words change.
 */
import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'

const sheet = (name: string): string =>
  readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8')

const rule = (css: string, selector: string): string =>
  css.split(`${selector} {`)[1]?.split('}')[0] ?? ''

test.each([
  ['home.css', '.lx-setup-step'],
  ['agents.css', ".lx-agents-row[aria-busy='true'] .lx-agents-said"],
])('%s %s is one line, cut at its end', (file, selector) => {
  const body = rule(sheet(file), selector)
  expect(body).toContain('white-space: nowrap')
  expect(body).toContain('text-overflow: ellipsis')
  expect(body).toContain('overflow: hidden')
})
