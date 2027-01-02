/**
 * On a call, while the agent works, whoever speaks is heard: the work ends, and the agent is told what they said.
 */
import { expect, test, setDefaultTimeout } from 'bun:test'
import { act } from 'react'

import { endCall, holdCall } from '../src/voice/call.ts'
import { openSpokenChat } from './support/spoken-chat.tsx'

// Each pause is waited for as it is, and some of these have three.
setDefaultTimeout(12_000)

const { said, fell, small, press, composer } = openSpokenChat()

const cancels = (chat: Awaited<ReturnType<typeof small>>) =>
  chat.types().filter((type) => type === 'cancel').length

test('who speaks at work is listened to: it ends at once, and all they said is the next message', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  expect([chat.asksFor(), composer().voice.phase]).toEqual(['Type to queue, or just speak', 'idle'])
  await chat.hears('нет не')
  expect([cancels(chat), chat.asksFor()]).toEqual([0, 'нет не'])
  await chat.hears('нет не туда открой')
  expect(cancels(chat)).toBe(1)
  await chat.draws('idle')
  // They are in the middle of it: the message's microphone waits, and nothing goes yet.
  expect([chat.starts(), chat.prompts()]).toEqual([1, []])
  await chat.says('Нет, не туда, открой Заметки.')
  expect([cancels(chat), chat.prompts()]).toEqual([
    1,
    [[{ kind: 'text', text: 'Нет, не туда, открой Заметки.' }]],
  ])
})

test('a short word that is no command ends the work as it is over', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  await chat.says('Быстрее!')
  await chat.draws('idle')
  expect([cancels(chat), chat.prompts()]).toEqual([1, [[{ kind: 'text', text: 'Быстрее!' }]]])
})

test('an "uh-huh" ends nothing, in Russian neither, and the ear stays open', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  for (const words of ['Uh huh.', 'Ага, угу.', 'Хорошо, спасибо.']) await chat.says(words)
  expect([cancels(chat), chat.prompts(), composer().draft.text]).toEqual([0, [], ''])
  expect(chat.asksFor()).toBe('Type to queue, or just speak')
})

test('the Russian words for "stop" stop, and are no message', async () => {
  for (const words of ['Стоп!', 'Подожди.', 'Так, стоп, хватит.']) {
    const chat = await small(true, true)
    await chat.draws('running')
    await chat.says(words)
    await chat.draws('idle')
    expect([words, cancels(chat), chat.prompts()]).toEqual([words, 1, []])
  }
})

test('a voice that breaks off after the work has ended leaves what was heard as the message', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  await chat.hears('открой лучше другой файл')
  await chat.draws('idle')
  await chat.ends('too-long')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'открой лучше другой файл' }]])
})

test('"stop" ends the work, and what is said next goes to the agent', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  await chat.says('Stop.')
  expect(chat.types()).toContain('cancel')
  await chat.draws('idle')
  expect(composer().voice.waits()).toBe(true)
  // Once more, to one that has stopped already.
  await chat.says('Stop!')
  expect([chat.prompts(), composer().voice.waits()]).toEqual([[], true])
  await chat.says('Use the other file')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'Use the other file' }]])
})

test('what is said after "stop" in one breath is sent once the agent has stopped', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  await chat.says('Stop, возьми другой файл')
  expect([chat.types().includes('cancel'), chat.prompts()]).toEqual([true, []])
  await chat.draws('idle')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'возьми другой файл' }]])
})

test('hung up or held before the agent has stopped, what was said after "stop" stays in the message, unsent', async () => {
  for (const leaves of [endCall, () => holdCall(true)]) {
    const chat = await small(true, true)
    await chat.draws('running')
    await chat.says('Stop, delete the branch')
    await act(async () => leaves())
    await chat.draws('idle')
    expect([chat.prompts(), composer().draft.text]).toEqual([[], 'delete the branch'])
    // Nor does it go by itself later: the next answer is over, and the call is on again.
    await act(async () => holdCall(false))
    await chat.draws('running')
    await chat.draws('idle')
    expect(chat.prompts()).toEqual([])
    await act(async () => endCall())
  }
})

test('typing while the agent works does not shut the ear for "stop", and a press speaks a message', async () => {
  const chat = await small(true, true)
  await chat.draws('running')
  await press('a')
  await act(async () => composer().type({ text: 'later', parts: [] }, 5))
  await chat.says('stop')
  expect([chat.types().includes('cancel'), composer().draft.text]).toEqual([true, 'later'])
  await chat.draws('idle')
  await act(async () => composer().type({ text: '', parts: [] }, 0))
  await chat.draws('running')
  await act(async () => composer().voice.start())
  await chat.hears('one more thing')
  expect(composer().voice.phase).toBe('listening')
})

test('"stop" said to a question ends the work, and answers nothing', async () => {
  const chat = await small(true, true)
  await chat.draws('running', true)
  await chat.says('Stop')
  expect([said, chat.types().includes('cancel')]).toEqual([[], true])
})

/** How often the ear for "stop" was opened. */
const ears = (chat: Awaited<ReturnType<typeof small>>) =>
  chat.types().filter((type) => type === 'voice.start').length - chat.starts()

test('a voice that has lasted its longest is followed by another, and nothing is said of it', async () => {
  const chat = await small(true)
  await chat.draws('running')
  await chat.hears('uh huh')
  expect(ears(chat)).toBe(1)
  await chat.ends('too-long')
  expect([ears(chat), fell]).toEqual([2, []])
  await chat.says('No, stop!')
  expect(said).toEqual(['stop'])
})

test('what ends the ear for "stop" is told only where the person can mend it', async () => {
  const chat = await small(true)
  await chat.draws('running')
  await chat.hears('uh huh')
  // Nothing of it is in the message.
  await chat.ends('broken')
  // It is opened anew: "stop" is to be heard for as long as the work goes on.
  expect([ears(chat), fell, composer().draft.text]).toEqual([2, [], ''])
  await chat.draws('idle')
  await chat.draws('running')
  await chat.ends('microphone-refused')
  expect(fell).toEqual(['microphone-refused'])
})

test('with no call nothing is heard while the agent works, nor after', async () => {
  const chat = await small(false, true)
  await chat.draws('running')
  await chat.draws('idle')
  expect(chat.types().filter((type) => type.startsWith('voice'))).toEqual([])
})
