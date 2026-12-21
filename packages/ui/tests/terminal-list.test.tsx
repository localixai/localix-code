/**
 * The terminals' list as a row reads: its name, and under it only what the name does not say
 * already, so a shell waiting in its folder is not called by that folder twice.
 */
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { TerminalEntry } from '@localix-code/contracts'
import { UNTOLD } from '@localix-code/contracts'

import { TerminalList } from '../src/terminals/terminal-list.tsx'

const entry = (over: Partial<TerminalEntry>): TerminalEntry => ({
  id: 't1',
  cwd: '/home/me/shop',
  folder: null,
  title: null,
  program: 'zsh',
  state: null,
  end: null,
  cols: 80,
  rows: 24,
  told: UNTOLD,
  ...over,
})

const rows = (list: readonly TerminalEntry[]) => {
  const html = renderToStaticMarkup(<TerminalList list={list} open={() => {}} start={null} />)
  return [...html.matchAll(/lx-row-title">([^<]*)<\/span>(?:.*?lx-row-folder">([^<]*)<)?/g)].map(
    (match) => [match[1], match[2] ?? null],
  )
}

test('a row never says its name again under it', () => {
  expect(rows([entry({})])).toEqual([['shop', 'zsh']])
  expect(rows([entry({ program: null, end: { code: 3, signal: null } })])).toEqual([
    ['shop', 'Ended with code 3'],
  ])
  expect(rows([entry({ program: null })])).toEqual([['shop', null]])
})

test('a program is named by its title, with the folder it runs in under it', () => {
  expect(rows([entry({ program: 'vim', title: 'vim README.md' })])).toEqual([
    ['vim README.md', 'shop'],
  ])
})

test('given close, a long press on a row opens its actions; none without', () => {
  const html = renderToStaticMarkup(
    <TerminalList list={[entry({})]} open={() => {}} start={null} close={() => {}} />,
  )
  expect(html).toContain('lx-hold-row')
  expect(html).toContain('aria-label="Actions for')
  expect(html).not.toContain('lx-swipe')
  const plain = renderToStaticMarkup(
    <TerminalList list={[entry({})]} open={() => {}} start={null} />,
  )
  expect(plain).not.toContain('lx-hold-row')
})
