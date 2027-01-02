/**
 * Hands free: a pause ends what was said, a longer one after a word nobody ends with, silence alone is
 * not waited on for ever; and a whole utterance may be a yes, a no or a word for the window itself.
 */
import { expect, test } from 'bun:test'

import { answerIn, commandIn, stopIn } from '../src/voice/spoken-words.ts'
import { isLeftOpen, STOP_PACE, Utterance } from '../src/voice/utterance.ts'

test('a pause after the last word ends it, counted anew with each word', () => {
  const said = new Utterance(0)
  said.heard('open', 1000)
  expect(said.due(1000)).toEqual({ does: 'done', within: 1800 })
  said.heard('open Safari', 2000)
  // The same words told again are no new ones.
  said.heard('open Safari', 2900)
  expect(said.due(2900)).toEqual({ does: 'done', within: 900 })
  expect(said.due(5000)).toEqual({ does: 'done', within: 0 })
})

test('a thought that is left open is waited for longer', () => {
  for (const text of ['write to Ada and', 'напиши Аде, что', 'first,', 'Открой почту и'])
    expect([text, isLeftOpen(text)]).toEqual([text, true])
  for (const text of ['open Safari', 'Что это?', 'напиши Аде.', ''])
    expect([text, isLeftOpen(text)]).toEqual([text, false])
  const said = new Utterance(0)
  said.heard('write to Ada and', 1000)
  expect(said.due(1000).within).toBe(3200)
})

test('a finished sentence waits for quiet and stable words together, in any script', () => {
  for (const text of ['All done.', '«Terminé !»', '送信した？', 'هل انتهى؟', 'हो गया।']) {
    const said = new Utterance(0)
    said.loud(0.7, 1000)
    said.heard(text, 1100)
    expect([text, said.due(1100).within]).toEqual([text, 1000])
    said.loud(0.7, 1500)
    expect(said.due(1650).within).toBe(950)
    said.heard(`… ${text}`, 2100)
    expect(said.due(2100).within).toBe(500)
    expect(said.due(2600).within).toBe(0)
  }
})

test('unpunctuated text needs confirmation, and a revision loses it', () => {
  const said = new Utterance(0)
  said.loud(0.7, 1000)
  said.heard('開いて', 1400)
  expect(said.due(1400).within).toBe(1800)
  said.heard('開いて', 1600)
  expect(said.due(1600).within).toBe(500)
  said.heard('開いてから', 1700)
  expect(said.due(1700).within).toBe(1800)
})

test('a continuation, or missing sound never takes the faster path', () => {
  for (const text of ['طيب،', '好，', 'ここで…', 'Well...', 'Wait —', 'show me and']) {
    const said = new Utterance(0)
    said.loud(0.7, 1000)
    said.heard(text, 1100)
    said.heard(text, 1500)
    expect([text, said.due(1500).within]).toEqual([text, 2800])
  }
  const silent = new Utterance(0)
  silent.heard('Ready.', 1200)
  expect(silent.due(1200).within).toBe(1800)
})

test('while the voice goes on it is not over, but a loud room does not hold it', () => {
  const said = new Utterance(0)
  said.loud(0.8, 900)
  said.heard('open', 1000)
  said.loud(0.7, 2100)
  expect(said.due(2200).within).toBe(600)
  said.loud(0.05, 2500)
  expect(said.due(2800).within).toBe(0)
  for (let at = 2600; at < 9000; at += 100) said.loud(0.8, at)
  expect(said.due(5300).within).toBe(0)
})

test('who says nothing gives way to another voice long before the longest one may last', () => {
  const said = new Utterance(500)
  expect(said.due(1500)).toEqual({ does: 'nobody', within: 299_000 })
})

test('yes and no are the whole of what was said, in English, and in any other language are the agent’s', () => {
  for (const text of ['Yes!', 'Go ahead', 'okay'])
    expect([text, answerIn(text)]).toEqual([text, true])
  for (const text of ['No', 'Not now.', 'Don’t'])
    expect([text, answerIn(text)]).toEqual([text, false])
  for (const text of ['yes and send it', 'So', 'Да', '好的'])
    expect([text, answerIn(text)]).toEqual([text, null])
})

test('a few words are the window’s own', () => {
  expect(commandIn('New session.')).toBe('anew')
  expect(commandIn('Thanks')).toBe('fold')
  expect(commandIn('Previous session')).toBe('before')
  expect(commandIn('Show sessions')).toBe('list')
  expect(commandIn('Open Localix Code')).toBe('home')
  expect(commandIn('Copy that')).toBe('copy')
  expect(commandIn('Stop listening.')).toBe('rest')
  expect(commandIn('Stop!')).toBe('stop')
  expect(commandIn('Copy the file to the desktop')).toBeNull()
})

/** What is left for the next message; null, it stops nothing. */
const rest = (text: string) => stopIn(text)?.rest ?? null

test('at work a word that stops counts at the beginning alone, and what follows it is the next message', () => {
  for (const said of ['Stop.', 'Stop, stop!', 'Wait.', 'Hold on...'])
    expect([said, rest(said)]).toEqual([said, ''])
  expect(rest('Stop, возьми другой файл.')).toBe('возьми другой файл.')
  expect(rest('Stop. Use C++, not Rust')).toBe('Use C++, not Rust')
  expect(rest('Stop the server first, please')).toBe('Stop the server first, please')
  for (const said of ['do not stop', 'stopwatch', 'waiter', ''])
    expect([said, rest(said)]).toEqual([said, null])
})

test('a short word may stand before the one that stops, and nothing else', () => {
  for (const said of ['No, stop!', 'Oh no, stop.', 'please stop', 'Hey, wait!', 'Ok, stop, stop'])
    expect([said, rest(said)]).toEqual([said, ''])
  expect(rest('No, stop. Use the other file')).toBe('Use the other file')
  expect(rest('No, stop doing that')).toBe('stop doing that')
  // Politeness alone is no next message.
  expect(rest('Stop, please.')).toBe('')
  for (const said of [
    'no stop signs there',
    "no, don't stop",
    'I said stop',
    'and then we stop',
    'the bus stop',
    'No.',
  ])
    expect([said, rest(said)]).toEqual([said, null])
})

test('"stop" is over half a second after the voice, however late its word came', () => {
  const said = new Utterance(0, STOP_PACE)
  said.loud(0.8, 1000)
  said.heard('No, stop', 1650)
  expect(said.due(1650)).toEqual({ does: 'done', within: 0 })
  // They go on speaking.
  said.loud(0.8, 1700)
  expect(said.due(1700).within).toBe(500)
  // Of any other words the pause is counted from the last one.
  const talk = new Utterance(0)
  talk.loud(0.8, 1000)
  talk.heard('open Safari', 1650)
  expect(talk.due(1650).within).toBe(1800)
})

test('at work "stop" is over sooner than any other words, and nobody’s silence ends the listening for minutes', () => {
  const said = new Utterance(0, STOP_PACE)
  expect(said.due(60_000)).toEqual({ does: 'nobody', within: 240_000 })
  said.heard('Stop', 61_000)
  expect(said.due(61_000)).toEqual({ does: 'done', within: 300 })
  said.heard('Stop, take', 61_100)
  expect(said.due(61_100)).toEqual({ does: 'done', within: 1800 })
})

/** How long is waited 300 ms after the last sound of `text`, which the computer takes to be over by so much. */
function waitsFor(text: string, done: number | null): number {
  const said = new Utterance(0)
  said.loud(0.7, 1000)
  said.heard(text, 1100)
  said.told(done)
  return said.due(1300).within
}

test('who has finished is not waited for, and who is thinking is, whatever the last word', () => {
  // Of the silence since the voice, no more than what parts two thoughts of one who goes on.
  expect(waitsFor('открой почту', 0.9)).toBe(800)
  expect(waitsFor('Rename the file and', 0.9)).toBe(800)
  expect(waitsFor('Rename the file.', 0.05)).toBe(3000)
  // Between the two nobody is cut short.
  expect(waitsFor('Rename the file.', 0.4)).toBe(1600)
  expect(waitsFor('Rename the file.', null)).toBe(800)
})

test('they go on, and what was told of the silence before is of no use', () => {
  const said = new Utterance(0)
  said.loud(0.7, 1000)
  said.heard('Rename the file', 1100)
  said.told(0.9)
  said.told(null)
  said.heard('Rename the file and', 1400)
  expect(said.due(1400).within).toBe(3200)
})

/** How long is waited after those words, said to an agent at work. */
const said = (text: string, finished: number | null) => {
  const one = new Utterance(0, STOP_PACE)
  one.loud(0.7, 1000)
  one.heard(text, 1100)
  one.told(finished)
  return one.due(1100).within
}

test('while an agent works a message ends as it ever does, and "stop" sooner', () => {
  expect(said('открой другой файл', 0.95)).toBe(1000)
  expect(said('открой другой', 0.1)).toBe(3200)
  expect(said('stop', null)).toBeLessThan(said('открой другой файл', null))
})
