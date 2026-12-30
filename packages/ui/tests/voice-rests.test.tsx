/**
 * Who talks by voice shuts the microphone by a press or by words, and it stays shut, whatever the agent answers,
 * until they speak by hand again; nothing of the agent's work ends by that.
 */
import { afterEach, expect, test } from 'bun:test'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Dictate } from '../src/voice/dictation.ts'
import { createDictation } from '../src/voice/dictation.ts'
import { putToRest } from '../src/voice/rests.ts'
import { VoiceDone } from '../src/voice/voice-done.tsx'
import { openSpokenChat } from './support/spoken-chat.tsx'

const { said, small, composer } = openSpokenChat()

afterEach(() => putToRest(false))

test('“stop listening” shuts it, and an answer does not open it again', async () => {
  const chat = await small(true)
  await chat.says('Stop listening.')
  expect([said, chat.prompts(), composer().voice.phase]).toEqual([[], [], 'idle'])
  const before = chat.types().filter((type) => type === 'voice.start').length
  await chat.draws('running')
  await chat.draws('idle')
  expect(chat.types().filter((type) => type === 'voice.start')).toHaveLength(before)
  await act(async () => putToRest(false))
  expect(composer().voice.waits()).toBe(true)
})

test('said while the agent works it shuts the microphone, and the work goes on', async () => {
  const chat = await small(false, true)
  await chat.draws('running')
  await chat.says('Stop listening')
  expect([chat.types().includes('cancel'), chat.prompts()]).toEqual([false, []])
  await chat.draws('idle')
  expect([chat.starts(), composer().voice.phase]).toEqual([0, 'idle'])
})

test('a thing that can be done there is done by its name', async () => {
  const chat = await small(true)
  await chat.says('Translate.')
  expect([said, chat.prompts()]).toEqual([['translate'], []])
})

test('the button of a microphone that only waits shuts it for good', async () => {
  const chat = await small(true)
  const dictation = createDictation()
  dictation.put({ phase: 'listening', alone: true })
  const did: string[] = []
  const voice = { dictation, phase: 'listening', cancel: () => did.push('cancel') } as never
  const at = document.createElement('div')
  document.body.append(at)
  const root = createRoot(at)
  await act(async () => root.render(<VoiceDone voice={voice as Dictate} sent={0} />))
  const button = at.querySelector('button')
  expect(button?.title).toBe('Stop Listening')
  await act(async () => button?.click())
  await act(async () => root.unmount())
  const before = chat.starts()
  await chat.draws('running')
  await chat.draws('idle')
  expect([did, chat.starts()]).toEqual([['cancel'], before])
})

test('after a button of the window was pressed it listens on, and what is attached stays', async () => {
  const chat = await small(true)
  const picture = { kind: 'image', mime: 'image/png', data: 'aGk=', name: null } as const
  await act(async () => composer().restore([picture]))
  await act(async () => composer().voice.start())
  await chat.says('Press Subscribe')
  expect(chat.prompts()).toEqual([])
  expect(composer().draft.parts).toHaveLength(1)
  const plain = await small(true)
  await plain.says('Press Subscribe')
  expect([plain.prompts(), composer().voice.waits()]).toEqual([[], true])
})

test('what is called so nowhere is sent as it was said', async () => {
  const chat = await small(true)
  await chat.says('Press Atlantis')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'Press Atlantis' }]])
})

test('“stop listening” over a question shuts the microphone, and answers nothing', async () => {
  const chat = await small(true)
  await chat.draws('running', true)
  await chat.says('Stop listening')
  expect([said, chat.types().includes('cancel'), composer().voice.phase]).toEqual([
    [],
    false,
    'idle',
  ])
})
