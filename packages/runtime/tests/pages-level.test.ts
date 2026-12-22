/**
 * The `@` list's pages (TERM-136): a window with web pages open offers them under a Pages row
 * at the top, after the board's; its level lists each page as the chip of that page (the same
 * ref the page in front is offered as), typed text filtering them; a host with no pages, or none
 * open, shows no row.
 */
import { describe, expect, test } from 'bun:test'

import type { PageRef } from '@localix-code/contracts'

import { standIn } from '../src/daemon-files.ts'
import { mentionLevel } from '../src/mentions/daemon-level.ts'
import { parseScope } from '../src/mentions/scope.ts'

const ANSWERS: Readonly<Record<string, unknown>> = {
  '_ai.localix/files/list': { entries: [{ name: 'src', kind: 'dir' }], truncated: false },
  '_ai.localix/files/search': { matches: [], truncated: false },
  '_ai.localix/work/list': { work: [] },
}

const request = standIn((method) => Promise.resolve(ANSWERS[method]))

const page = (id: string, url: string, label: string): PageRef => ({
  kind: 'page',
  target: { kind: 'internal', id },
  url,
  label,
  epoch: 'e3',
})

const OPEN = [
  page('a', 'https://shop.test/checkout', 'Checkout · Shop'),
  page('b', 'http://localhost:5173/', 'localhost:5173'),
]

describe('the @ list’s pages', () => {
  test('the top leads into the open pages, before the folder', async () => {
    const level = await mentionLevel({ request, pages: () => OPEN }, '/w/shop', '', null)
    expect(level.results.map((row) => [row.label, row.detail, row.scope])).toEqual([
      ['Pages', '2 pages', 'pages'],
      ['src', '', 'dir:/w/shop/src'],
    ])
    expect(level.results[0]).toMatchObject({ ref: null, icon: 'page', group: 'context' })
  })

  test('no row when no page is open, or the host has none', async () => {
    const none = await mentionLevel({ request, pages: () => [] }, '/w/shop', '', null)
    const without = await mentionLevel({ request }, '/w/shop', '', null)
    expect(none.results.map((row) => row.label)).toEqual(['src'])
    expect(without.results.map((row) => row.label)).toEqual(['src'])
  })

  test('typed at the top, the Pages row is found by its name', async () => {
    const level = await mentionLevel({ request, pages: () => OPEN }, '/w/shop', 'pag', null)
    expect(level.results.map((row) => row.label)).toContain('Pages')
  })

  test('its level: each page as its own chip, by title, its address beside', async () => {
    const level = await mentionLevel({ request, pages: () => OPEN }, '/w/shop', '', 'pages')
    expect(level.results.map((row) => [row.label, row.detail])).toEqual([
      ['Checkout · Shop', 'shop.test/checkout'],
      ['localhost:5173', 'localhost:5173'],
    ])
    expect(level.results[0]?.ref).toEqual(OPEN[0] ?? null)
    expect(level.results[0]).toMatchObject({ scope: null, icon: 'page', group: 'context' })
    expect(level.crumbs).toEqual([{ scope: 'pages', label: 'Pages' }])
  })

  test('typed text filters the level by the page’s words', async () => {
    const level = await mentionLevel({ request, pages: () => OPEN }, '/w/shop', 'check', 'pages')
    expect(level.results.map((row) => row.label)).toEqual(['Checkout · Shop'])
  })

  test('the level’s scope reads back as itself', () => {
    expect(parseScope('pages')).toEqual({ level: 'pages' })
  })
})
