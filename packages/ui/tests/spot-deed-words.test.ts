/**
 * What the window can do is asked for in plain words: a sentence a person says, polite or not, is the
 * button's as long as it says no more than that; anything beside it is the agent's to understand.
 */
import { expect, test } from 'bun:test'

import { deedIn } from '../src/spot/deed-words.ts'
import type { DeedId } from '../src/spot/deeds.ts'
import { DEEDS } from '../src/spot/deeds.ts'
import { commandIn } from '../src/voice/spoken-words.ts'

const ALL = Object.keys(DEEDS) as DeedId[]

test('a plain sentence is the button’s, polite or not', () => {
  const all: readonly (readonly [string, DeedId])[] = [
    ['Translate.', 'translate'],
    ['Can you translate this, please?', 'translate'],
    ['Please fix my mistakes', 'fix'],
    ['Make it shorter.', 'shorten'],
    ['Could you make this more formal?', 'formal'],
    ['What is this about?', 'summarize'],
    ['Give me a summary, please.', 'summarize'],
    ['Write a reply for me', 'reply'],
    ['What does the error mean?', 'explainError'],
    ['Help me choose', 'choose'],
    ['Write tests for this code', 'testCode'],
  ]
  for (const [said, id] of all) expect({ said, id: deedIn(said, ALL) }).toEqual({ said, id })
})

test('what says more than the button does is the agent’s, and so is what cannot be done there', () => {
  for (const said of [
    'Translate this into French',
    'Fix the build',
    'Do not translate this',
    'Reply that I will be late',
    'Summarize the last three emails',
    'What about that?',
    'true',
    'Not now',
    'please',
    'it',
    'Переведи это',
  ])
    expect({ said, id: deedIn(said, ALL) }).toEqual({ said, id: null })
  expect(deedIn('Translate this', ['summarize', 'find'])).toBeNull()
})

test('of two with one name the nearer is meant', () => {
  expect(deedIn('translate it', ['translateRead', 'translate'])).toBe('translateRead')
})

test('no two of one place are asked for by the same words but those that do the same', () => {
  const twins = new Set([
    'translate',
    'translateRead',
    'summarize',
    'aboutFiles',
    'explain',
    'explainCode',
  ])
  const alone = ALL.filter((id) => !twins.has(id))
  for (const id of alone) expect([id, deedIn(DEEDS[id].label, alone)]).toEqual([id, id])
})

test('the window’s own words may be polite too, and a wish about the app is not one of them', () => {
  expect(commandIn('Can you start a new session, please?')).toBe('anew')
  expect(commandIn('Please stop listening')).toBe('rest')
  expect(commandIn('Close it')).toBeNull()
})

test('what is said together or written in another way is the same', () => {
  expect(deedIn("What's this about?", ALL)).toBe('summarize')
  expect(deedIn('Summarise the page', ALL)).toBe('summarize')
})

test('over an answer that stands a plain sentence is about that, and only the button’s own name is the button', () => {
  expect(deedIn('Make it shorter', ALL, true)).toBeNull()
  expect(deedIn('Shorten, please', ALL, true)).toBe('shorten')
})
