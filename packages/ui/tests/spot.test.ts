/**
 * What is offered where a person is in another app: the map of kinds and deeds is whole, the nearest
 * thing gives the first buttons and what stands round it the next, a secret gives none, and a thing
 * nobody named still has something. The spots are as real apps on a Mac told of themselves.
 */
import { expect, test } from 'bun:test'

import { DEEDS } from '../src/spot/deeds.ts'
import type { DeedId } from '../src/spot/deeds.ts'
import { kindsOf } from '../src/spot/kind-of.ts'
import { deedsOf, KINDS } from '../src/spot/kinds.ts'
import type { KindId } from '../src/spot/kinds.ts'
import { offersOf } from '../src/spot/offers.ts'
import { PLACES } from '../src/spot/place-kinds.ts'
import { placeOf } from '../src/spot/places.ts'
import type { Can, Control, Part, Spot } from '../src/spot/spot.ts'
import { PARTS } from '../src/spot/spot.ts'

const control = (part: Part, value: string | null = null, can: readonly Can[] = []): Control => ({
  part,
  name: '',
  value,
  can,
})

interface At {
  readonly app?: string
  readonly address?: string
  readonly path?: readonly Control[]
  readonly chosen?: Partial<Spot['chosen']>
  readonly fields?: number
}

const spot = ({ app = 'com.example.app', address, path = [], chosen, fields = 0 }: At): Spot => ({
  app: { id: app, name: 'App' },
  window: { title: 'Window', file: null, address: address ?? null },
  path,
  chosen: { text: '', editable: false, files: [], rows: 0, ...chosen },
  fields,
})

const atHand = (at: At): readonly DeedId[] => offersOf(spot(at)).atHand
const SAFARI = 'com.apple.Safari'

test('every deed is of some kind, and no kind lists one twice', () => {
  const used = new Set<DeedId>()
  for (const id of Object.keys(KINDS) as KindId[])
    for (const place of [null, ...PLACES]) {
      const deeds = deedsOf(id, place)
      expect(deeds.length).toBeGreaterThan(0)
      expect(new Set(deeds).size).toBe(deeds.length)
      for (const deed of deeds) used.add(deed)
    }
  expect(Object.keys(DEEDS).filter((id) => !used.has(id as DeedId))).toEqual([])
})

test('no place is without a button but one with a secret', () => {
  for (const part of PARTS)
    for (const value of [null, '', 'words']) {
      const { atHand: first } = offersOf(spot({ path: [control(part, value)] }))
      if (part === 'secret') expect(first).toEqual([])
      else expect(first.length).toBeGreaterThan(0)
    }
  expect(
    offersOf(spot({ app: 'com.1password.1password', path: [control('line', 'a')] })).all,
  ).toEqual([])
})

test('a text is put right, an empty place is answered by what the app is for', () => {
  expect(atHand({ path: [control('text', 'helo')] }).slice(0, 2)).toEqual(['fix', 'translate'])
  const blank = [control('text', '')]
  expect(atHand({ app: 'com.apple.MobileSMS', path: blank })[0]).toBe('reply')
  expect(atHand({ app: SAFARI, address: 'https://www.reddit.com/r/rust', path: blank })[0]).toBe(
    'comment',
  )
  expect(atHand({ app: 'com.apple.Terminal', path: blank })[0]).toBe('shellCommand')
  expect(atHand({ app: 'com.apple.TextEdit', path: blank })[0]).toBe('draft')
})

test('a field of a form offers itself, then the form, then the page', () => {
  const path = [control('line', ''), control('form'), control('page')]
  const first = atHand({ app: SAFARI, address: 'https://shop.example/order', path, fields: 12 })
  expect(first).toEqual(['fillField', 'fillForm', 'summarize'])
  // Nothing calls it a form, but it has as many fields as one.
  expect(atHand({ path: [control('line', '')], fields: 5 })).toContain('fillForm')
  expect(atHand({ path: [control('line', '')], fields: 1 })).not.toContain('fillForm')
})

test('what is chosen goes before what it stands in', () => {
  const page = { app: SAFARI, address: 'https://example.com/a' }
  expect(atHand({ ...page, chosen: { text: 'a claim' } })[0]).toBe('explain')
  const typed = [control('text', 'one two')]
  expect(atHand({ path: typed, chosen: { text: 'two', editable: true } })[0]).toBe('fix')
  expect(atHand({ app: 'com.apple.finder', chosen: { files: ['/a.pdf'] } })[0]).toBe('aboutFiles')
  expect(atHand({ app: 'com.apple.systempreferences', chosen: { rows: 1 } })[0]).toBe('setting')
})

test('a button of a question and a line of a letter give way to what they stand in', () => {
  expect(atHand({ path: [control('button'), control('dialog')] })[0]).toBe('dialog')
  expect(atHand({ app: 'com.apple.mail', path: [control('words', 'Hello')] })[0]).toBe('summarize')
  expect(atHand({ path: [control('button')] })[0]).toBe('whatIf')
})

test('a control the app does not name is told by what can be done with it', () => {
  const kind = (can: Can, value: string | null = null) =>
    kindsOf(spot({ path: [control('unknown', value, [can])] }), null)[0]
  expect(kind('write')).toBe('line-blank')
  expect(kind('step')).toBe('amount')
  expect(kind('unfold')).toBe('menu')
  expect(kind('press')).toBe('button')
  // Nothing at all is told: it is looked at, and the app's own commands are at hand.
  expect(atHand({ path: [control('unknown')] })).toEqual(['look', 'offer', 'command'])
  expect(atHand({})).toEqual(['look', 'offer', 'command'])
})

test('on a site nobody knows a field is told by what it calls itself', () => {
  const firsts: readonly (readonly [string, DeedId])[] = [
    ['Leave a comment', 'comment'],
    ['Write a message…', 'reply'],
    ['What the company does', 'draft'],
  ]
  for (const [name, deed] of firsts) {
    const path = [{ ...control('text', '', ['write']), name }]
    expect(atHand({ app: SAFARI, address: 'https://blog.example/a', path })[0]).toBe(deed)
  }
})

test('a site is told by its host, and never by one that only ends alike', () => {
  const at = (address: string) => placeOf(spot({ app: SAFARI, address }))
  expect(at('https://docs.google.com/spreadsheets/d/1')).toBe('sheet')
  expect(at('https://x.com/messages/1')).toBe('chat')
  expect(at('https://x.com/someone')).toBe('thread')
  expect(at('https://unknownflix.com/')).toBe('browser')
  expect(at('https://notnetflix.com/')).toBe('browser')
  expect(at('https://outlook.live.com/calendar/0')).toBe('calendar')
  expect(at('https://outlook.live.com/mail/0')).toBe('mail')
  expect(at('https://github.com/a/b/pull/1')).toBe('review')
  expect(placeOf(spot({ app: 'com.jetbrains.intellij' }))).toBe('code')
  expect(placeOf(spot({}))).toBeNull()
})
