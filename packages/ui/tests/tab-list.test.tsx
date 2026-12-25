/**
 * The phone's list of open tabs as a row reads: its name, and under it only what the name does not say
 * already, so a shell waiting in its folder is not called by that folder twice.
 */
import { expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { TerminalEntry } from '@localix-code/contracts'
import { UNTOLD } from '@localix-code/contracts'

import type { PageRow } from '../src/workspace/tab-list.tsx'
import { TabList } from '../src/workspace/tab-list.tsx'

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

const nothing = () => {}

const drawn = (list: readonly TerminalEntry[], pages: readonly PageRow[] = []) =>
  renderToStaticMarkup(
    <TabList
      pages={pages}
      openPage={nothing}
      closePages={nothing}
      devices={[]}
      openDevice={null}
      closeDevice={nothing}
      list={list}
      open={nothing}
      start={null}
      close={nothing}
    />,
  )

const rows = (list: readonly TerminalEntry[], pages: readonly PageRow[] = []) => {
  const html = drawn(list, pages)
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

const page = (id: string, title: string | null): PageRow => ({
  id,
  title,
  url: `http://localhost:3000/${id}/`,
})

test('pages come before the terminals, each by its title over its address', () => {
  expect(rows([entry({})], [page('cart', 'Cart')])).toEqual([
    ['Cart', 'localhost:3000/cart'],
    ['shop', 'zsh'],
  ])
  expect(rows([], [page('cart', null)])).toEqual([['localhost:3000/cart', null]])
})

test('every tab has its own Close, and two pages one for all', () => {
  expect(drawn([entry({})], [page('cart', 'Cart')])).toContain('aria-label="Close Cart"')
  expect(drawn([entry({})])).toContain('aria-label="Close shop"')
  expect(drawn([], [page('a', 'A')])).not.toContain('Close All Pages')
  expect(drawn([], [page('a', 'A'), page('b', 'B')])).toContain('Close All Pages')
})

test('with nothing open the page says so', () => {
  expect(drawn([])).toContain('No Tabs')
})
