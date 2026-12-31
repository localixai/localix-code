/**
 * What the window over other apps is drawn as at each moment: one line while the agent works, the
 * question it asks, an answer to read; and what that one line says, in the agent's own words.
 */
import { describe, expect, test } from 'bun:test'

import type { Item, SessionId, SessionRow } from '@localix-code/contracts'

import {
  askedIn,
  faceOf,
  isLong,
  projectsOf,
  repliedIn,
  saysOf,
  talkOf,
} from '../src/spot/spot-face.ts'

const user = (words: string) =>
  ({ kind: 'user', echo: 'confirmed', parts: [{ kind: 'text', text: words }] }) as unknown as Item
const text = (markdown: string) => ({ kind: 'text', markdown, subagent: null }) as unknown as Item
const thought = (markdown: string) =>
  ({ kind: 'thought', markdown, startedAt: 1, subagent: null }) as unknown as Item
const tool = (title: string) => ({ kind: 'tool', tool: 'read', title }) as unknown as Item

const at = { asks: false, busy: false, asked: true, open: false }

describe('the face', () => {
  test('nothing asked yet, it is a field; asked, a line, and then the answer', () => {
    expect(faceOf({ ...at, asked: false })).toBe('fresh')
    expect(faceOf({ ...at, busy: true })).toBe('works')
    expect(faceOf(at)).toBe('answer')
  })

  test('a question comes before all else, whether the talk is unfolded or not', () => {
    expect(faceOf({ ...at, busy: true, asks: true })).toBe('asks')
    expect(faceOf({ ...at, busy: true, asks: true, open: true })).toBe('asks')
  })

  test('unfolded, the talk is read while the agent works on', () => {
    expect(faceOf({ ...at, busy: true, open: true })).toBe('answer')
  })

  test('an agent begun by another device works in a window where nothing was asked', () => {
    expect(faceOf({ ...at, asked: false, busy: true })).toBe('works')
  })
})

describe('the line', () => {
  test('it says what came last: a step by its title, words by their last sentence begun', () => {
    expect(saysOf([user('tidy up'), text('I look at the desktop.')])).toBe('I look at the desktop.')
    expect(saysOf([user('a'), text('All is there.\n\n---\n-')])).toBe('All is there.')
    expect(saysOf([user('tidy up'), text('I look.'), tool('List the files')])).toBe(
      'List the files',
    )
    expect(saysOf([user('a'), text('First.\n\n- **Two** files `a.ts`')])).toBe('Two files a.ts')
  })

  test('a step of a server’s tool is said by a name, never by its tool’s own', () => {
    const uses = (input: unknown) =>
      ({ ...tool('mcp__window__app'), input: JSON.stringify(input) }) as unknown as Item
    const said = (program: string) => saysOf([user('a'), uses({ program })])
    expect(said("open('Calculator'); click('3')")).toBe('Use Calculator')
    expect(said("Application('Notes'); Application('Notes').notes.name()")).toBe('Use Notes')
    expect(said("Application('Mail'); open('Safari')")).toBe('Use Mail and Safari')
    expect(said("open('A'); open('B'); open('C')")).toBe('Use A and 2 more')
    expect(said("open('~/Letters/letter.txt'); click('Save')")).toBe('Use letter.txt')
    expect(said("open('https://example.com/a?b=1')")).toBe('Use example.com')
    expect(said("press('Enter'); reopen('x')")).toBe('Use an app')
    expect(saysOf([user('a'), uses({ stop: true })])).toBe('Stop the program')
    expect(saysOf([user('a'), tool('mcp__tracker__create_issue')])).toBe('Create issue')
  })

  test('a thought is not said, nor what was said to an older question', () => {
    expect(saysOf([user('a'), text('Old.'), user('b')])).toBeNull()
    expect(saysOf([user('a'), thought('hm')])).toBeNull()
  })

  test('words past a line or two are read as an answer', () => {
    expect(isLong('Done.')).toBe(false)
    expect(isLong('One paragraph.\n\nAnother.')).toBe(true)
    expect(isLong('word '.repeat(60))).toBe(true)
  })
})

describe('the answer', () => {
  test('it stands in the whole talk, every question and step in its place', () => {
    const items = [text('Hello.'), user('a'), text('Old.'), user('b'), tool('Edit'), text('Done.')]
    expect(talkOf(items, false)).toEqual(items)
  })

  test('the question a talk began with is not said twice: the head says it, until there is another', () => {
    const items = [user('a'), tool('Edit'), text('Done.')]
    expect(talkOf(items, false)).toEqual(items.slice(1))
    expect(talkOf([...items, user('b')], false)).toEqual([...items, user('b')])
  })

  test('a text for the app is drawn as one, so its words are not among the rest', () => {
    const items = [user('a'), text('Old.'), user('Fix'), text('1| the cat')]
    expect(talkOf(items, true)).toEqual(items.slice(0, 3))
    expect(talkOf([user('Fix'), text('1| the cat')], true)).toEqual([])
  })

  test('the head says what was asked, the app’s chip left out', () => {
    const chip = { kind: 'ref', ref: { kind: 'view', at: 'own', label: 'Mail' } }
    const asked = { ...user(' Summarize '), parts: [chip, { kind: 'text', text: ' Summarize ' }] }
    expect(askedIn([user('old'), asked as unknown as Item, text('x')])).toBe('Summarize')
    expect(askedIn([])).toBe('')
  })
})

const row = (cwd: string, orderAt: number) =>
  ({ id: `${cwd}${orderAt}` as SessionId, cwd, orderAt }) as unknown as SessionRow

describe('the projects', () => {
  test('the one of now first, then those worked in last, each once and by a name that tells it', () => {
    const rows = [row('/a/shop', 1), row('/a/site', 9), row('/b/shop', 5), row('/a/site', 2)]
    expect(projectsOf('/a/shop', rows)).toEqual([
      { path: '/a/shop', name: 'shop', near: '/a' },
      { path: '/a/site', name: 'site', near: null },
      { path: '/b/shop', name: 'shop', near: '/b' },
    ])
  })

  test('with none open, those worked in last', () => {
    expect(projectsOf(null, [row('/a/site', 9), row('', 10)]).map(({ path }) => path)).toEqual([
      '/a/site',
    ])
  })
})

test('an answer is read on a call from its beginning, as plain words', () => {
  expect(repliedIn([user('a'), text('**Done**: it is dark.\n\n- Shall I go on?')])).toBe(
    'Done: it is dark. Shall I go on?',
  )
  expect(repliedIn([text('Before.'), user('a')])).toBeNull()
})
