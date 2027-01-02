/**
 * On a call no key is needed: what is said goes as the person falls silent, the microphone opens again
 * after the answer, a yes answers a question, and a few words are the window's own. With no call nothing
 * of it happens by itself.
 */
import { expect, test } from 'bun:test'
import { act } from 'react'

import { openSpokenChat, PAUSE_MS } from './support/spoken-chat.tsx'

const { said, small, press, composer } = openSpokenChat()

test('what is said goes as they fall silent, and it listens again after the answer', async () => {
  const chat = await small()
  expect([chat.starts(), composer().voice.waits()]).toEqual([1, true])
  await chat.says('open Safari')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'open Safari' }]])
  await chat.draws('running')
  expect(composer().voice.phase).toBe('idle')
  await chat.draws('idle')
  expect([composer().voice.waits(), composer().draft.text]).toEqual([true, ''])
})

test('a yes answers the question that stands, and other words are asked again', async () => {
  const chat = await small()
  await chat.draws('running', true)
  expect(chat.starts()).toBe(2)
  await chat.says('and what is it')
  expect([said, chat.starts()]).toEqual([[], 3])
  await chat.says('Yes.')
  expect([said, chat.prompts()]).toEqual([['yes'], []])
})

test('what was said to one question is no answer to the next', async () => {
  const chat = await small()
  await chat.draws('running', 'Delete it?')
  await chat.speaks('Yes.')
  await chat.draws('running', 'Send it?')
  await chat.finishes('Yes.')
  expect([said, chat.prompts()]).toEqual([[], []])
  await chat.says('Yes.')
  expect(said).toEqual(['yes'])
})

test('a message half said as a question comes stays a message', async () => {
  const chat = await small()
  await chat.speaks('Yes, and then')
  await chat.draws('running', 'Delete it?')
  await chat.finishes('Yes.')
  expect([said, chat.prompts(), composer().draft.text]).toEqual([[], [], 'Yes, and then'])
})

test('the answers to a question are told to the voice while it stands, and not after', async () => {
  const chat = await small()
  expect(chat.likely()).toEqual(['yes', 'no'])
  await chat.draws('running', true)
  expect(chat.likely()).toContain('Postgres')
  await chat.says('Yes.')
  await chat.draws('running')
  await chat.draws('idle')
  expect([chat.starts(), chat.likely().includes('Postgres')]).toEqual([3, false])
})

test('what was heard and came to nothing is listened for again', async () => {
  const chat = await small()
  await chat.hears('Hm')
  await act(async () => Bun.sleep(PAUSE_MS))
  await chat.comesToNothing()
  expect([chat.starts(), chat.prompts()]).toEqual([2, []])
})

test('a word for the window is no message', async () => {
  const chat = await small()
  await chat.says('New session')
  expect([said, chat.prompts()]).toEqual([['anew'], []])
})

test('a word the window has nothing to do for is a message', async () => {
  const chat = await small()
  await chat.says('Insert')
  expect([said, chat.prompts()]).toEqual([[], [[{ kind: 'text', text: 'Insert' }]]])
})

const puts = (chat: Awaited<ReturnType<typeof small>>, insert: string) =>
  act(async () =>
    chat.field()?.dispatch({ changes: { from: 0, insert }, userEvent: 'input.paste' }),
  )

test('while it only waits the field is written in as ever, and the voice gives way', async () => {
  const chat = await small()
  expect([composer().voice.waits(), chat.field()?.state.readOnly]).toEqual([true, false])
  await puts(chat, 'pasted')
  expect([composer().draft.text, composer().voice.phase]).toEqual(['pasted', 'idle'])
})

test('the first word has the field to itself', async () => {
  const chat = await small()
  await chat.hears('open')
  expect([composer().voice.waits(), chat.field()?.state.readOnly]).toEqual([false, true])
})

test('typed in, the microphone waits until that message has gone', async () => {
  const chat = await small()
  await act(async () => composer().type({ text: 'typed', parts: [] }, 5))
  expect([composer().voice.phase, chat.types().at(-1)]).toEqual(['idle', 'voice.cancel'])
  await act(async () => void composer().send())
  await chat.draws('running')
  await chat.draws('idle')
  expect([chat.starts(), composer().voice.waits()]).toEqual([2, true])
})

test('keys pressed elsewhere leave a call as it is', async () => {
  const chat = await small()
  await press('a')
  await press('Escape')
  expect([chat.starts(), composer().voice.waits()]).toEqual([1, true])
})

test('over a question Return and Escape are the voice’s while somebody speaks', async () => {
  const chat = await small()
  await chat.draws('running', true)
  expect(await press('Enter')).toBe(false)
  await chat.hears('and what')
  expect(await press('Escape')).toBe(true)
  // Dropped, and listened for again.
  expect([said, composer().voice.waits()]).toEqual([[], true])
})

test('keys of an input method, of another editor and of a dialog over it stay theirs', async () => {
  const chat = await small()
  await chat.draws('running', true)
  await chat.hears('and what')
  // WebKit tells the Return that ends a composition only by its old number.
  expect(await press('Enter', { isComposing: true })).toBe(false)
  expect(await press('Enter', { keyCode: 229 })).toBe(false)
  const beside = document.body.appendChild(document.createElement('textarea'))
  for (const key of ['Enter', 'Escape']) expect(await press(key, {}, beside)).toBe(false)
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('aria-modal', 'true')
  expect(await press('Escape', {}, dialog)).toBe(false)
  dialog.remove()
  expect([composer().voice.phase, composer().voice.waits()]).toEqual(['listening', false])
  expect(await press('Escape')).toBe(true)
})

test('with no call it opens for a press alone, and sends nothing by itself', async () => {
  const chat = await small(false)
  expect(chat.starts()).toBe(0)
  await act(async () => composer().voice.start())
  await chat.speaks('open Safari')
  expect(chat.types().at(-1)).toBe('voice.start')
  await act(async () => composer().voice.finish())
  await chat.finishes('open Safari')
  expect([chat.prompts(), composer().draft.text.trim()]).toEqual([[], 'open Safari'])
})
