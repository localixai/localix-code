/**
 * Somebody on a call goes to another window of the app in the middle of a sentence: what they had said comes with the call, stands in the message there, and
 * goes with the rest of it, whichever microphone heard it.
 */
import { expect, test } from 'bun:test'
import { act } from 'react'

import { callMoved, callNow, endCall, holdCall, takeCall } from '../src/voice/call.ts'
import { CALL, closeOthers, other, told } from './support/call-way.ts'
import { openSpokenChat } from './support/spoken-chat.tsx'

const { small: smallWindow, composer } = openSpokenChat()

/** The chat in the window they come to, with what they had said in the other. */
async function comes(said: string, state: 'idle' | 'running' = 'idle') {
  const chat = await smallWindow(false, true)
  await chat.draws(state)
  await act(async () => takeCall({ ...CALL, session: chat.id, said }))
  await act(async () => Bun.sleep(200))
  return chat
}
const text = (words: string) => [{ kind: 'text', text: words }] as const

test('what is said so far is known of the call, by the message’s microphone and by the one at work', async () => {
  const chat = await smallWindow(true, true)
  await chat.hears('rename the')
  expect(callNow()?.said).toBe('rename the')
  await chat.says('rename the file')
  expect(callNow()?.said).toBe('')
  await chat.draws('running')
  await chat.hears('нет возьми другой')
  expect(callNow()?.said).toBe('нет возьми другой')
  await chat.draws('idle')
  await chat.says('нет возьми другой файл')
  expect(callNow()?.said).toBe('')
})

test('it stands in the message of the other window, and goes with the rest', async () => {
  const chat = await comes('rename the')
  expect([composer().draft.text, chat.prompts()]).toEqual(['rename the', []])
  await chat.says('other file')
  expect(chat.prompts()).toEqual([[...text('rename the other file')]])
})

test('with nothing more said it goes as it is', async () => {
  const chat = await comes('rename the file')
  await act(async () => Bun.sleep(2700))
  expect(chat.prompts()).toEqual([[...text('rename the file')]])
  expect(composer().draft.text).toBe('')
})

test('said over an agent at work, it goes with the rest too', async () => {
  const chat = await comes('нет возьми', 'running')
  await chat.says('другой файл пожалуйста')
  await chat.draws('idle')
  expect(chat.prompts()).toEqual([[...text('нет возьми другой файл пожалуйста')]])
})

test('the window they left keeps none of it', async () => {
  const small = other()
  const chat = await smallWindow(true, true)
  await chat.hears('rename the')
  await act(async () => {
    await small.says({ here: true })
    await told()
  })
  expect([callNow(), callMoved(), composer().draft.text]).toEqual([null, true, ''])
  closeOthers()
})

test('a call that is held keeps it in the message, and no more', async () => {
  const chat = await smallWindow(true, true)
  await chat.hears('rename the')
  await act(async () => holdCall(true))
  expect([composer().draft.text, callNow()?.said]).toEqual(['rename the', ''])
  await act(async () => endCall())
  expect(chat.prompts()).toEqual([])
})
