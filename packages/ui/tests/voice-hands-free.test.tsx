/**
 * Who talks by voice needs no key: what they say goes as they fall silent, the microphone opens again
 * after the answer, a yes answers a question, and a few words are the window's own. With the
 * keyboard as their choice nothing of it happens by itself.
 */
import { expect, test } from 'bun:test'
import { act } from 'react'

import { setPreference } from '../src/lib/preferences.ts'
import { openSpokenChat, PAUSE_MS } from './support/spoken-chat.tsx'

const { page, said, fell, small, press, composer } = openSpokenChat()

test('what is said goes as they fall silent, and it listens again after the answer', async () => {
  const chat = await small(true)
  expect([chat.starts(), composer().voice.waits()]).toEqual([1, true])
  await chat.says('open Safari')
  expect(chat.prompts()).toEqual([[{ kind: 'text', text: 'open Safari' }]])
  await chat.draws('running')
  expect(composer().voice.phase).toBe('idle')
  await chat.draws('idle')
  expect([composer().voice.waits(), composer().draft.text]).toEqual([true, ''])
})

test('a yes answers the question that stands, and other words are asked again', async () => {
  const chat = await small(true)
  await chat.draws('running', true)
  expect(chat.starts()).toBe(2)
  await chat.says('and what is it')
  expect([said, chat.starts()]).toEqual([[], 3])
  await chat.says('Yes.')
  expect([said, chat.prompts()]).toEqual([['yes'], []])
})

test('what was said to one question is no answer to the next', async () => {
  const chat = await small(true)
  await chat.draws('running', 'Delete it?')
  await chat.speaks('Yes.')
  await chat.draws('running', 'Send it?')
  await chat.finishes('Yes.')
  expect([said, chat.prompts()]).toEqual([[], []])
  await chat.says('Yes.')
  expect(said).toEqual(['yes'])
})

test('a message half said as a question comes stays a message', async () => {
  const chat = await small(true)
  await chat.speaks('Yes, and then')
  await chat.draws('running', 'Delete it?')
  await chat.finishes('Yes.')
  expect([said, chat.prompts(), composer().draft.text]).toEqual([[], [], 'Yes, and then'])
})

test('the answers to a question are told to the voice while it stands, and not after', async () => {
  const chat = await small(true)
  expect(chat.likely()).toEqual(['yes', 'no'])
  await chat.draws('running', true)
  expect(chat.likely()).toContain('Postgres')
  await chat.says('Yes.')
  await chat.draws('running')
  await chat.draws('idle')
  expect([chat.starts(), chat.likely().includes('Postgres')]).toEqual([3, false])
})

test('what was heard and came to nothing is listened for again', async () => {
  const chat = await small(true)
  await chat.hears('Hm')
  await act(async () => Bun.sleep(PAUSE_MS))
  await chat.comesToNothing()
  expect([chat.starts(), chat.prompts()]).toEqual([2, []])
})

test('a word for the window is no message', async () => {
  const chat = await small(true)
  await chat.says('New session')
  expect([said, chat.prompts()]).toEqual([['anew'], []])
})

test('a word the window has nothing to do for is a message', async () => {
  const chat = await small(true)
  await chat.says('Insert')
  expect([said, chat.prompts()]).toEqual([[], [[{ kind: 'text', text: 'Insert' }]]])
})

test('it gives way to the hands, and is there again after the answer to a typed message', async () => {
  const chat = await small(true)
  await act(async () =>
    composer().voice.key(new page.KeyboardEvent('keydown', { key: 'a' }) as never),
  )
  expect([composer().voice.phase, chat.types().at(-1)]).toEqual(['idle', 'voice.cancel'])
  await act(async () => composer().type({ text: 'typed', parts: [] }, 5))
  await act(async () => void composer().send())
  await chat.draws('running')
  await chat.draws('idle')
  expect(chat.starts()).toBe(2)
  const other = await small(false)
  expect(other.starts()).toBe(0)
})

const puts = (chat: Awaited<ReturnType<typeof small>>, insert: string) =>
  act(async () =>
    chat.field()?.dispatch({ changes: { from: 0, insert }, userEvent: 'input.paste' }),
  )

test('while it only waits the field is written in as ever, and the voice gives way', async () => {
  const chat = await small(true)
  expect([composer().voice.waits(), chat.field()?.state.readOnly]).toEqual([true, false])
  await puts(chat, 'pasted')
  expect([composer().draft.text, composer().voice.phase]).toEqual(['pasted', 'idle'])
})

test('who types elsewhere on the page keeps the keys there as the voice gives way', async () => {
  const chat = await small(true)
  const search = document.createElement('input')
  document.body.append(search)
  search.focus()
  expect(composer().voice.waits()).toBe(true)
  await act(async () => {
    const event = new page.KeyboardEvent('keydown', { key: 'a', bubbles: true })
    search.dispatchEvent(event as never)
  })
  expect([composer().voice.phase, document.activeElement === search]).toEqual(['idle', true])
  expect(chat.starts()).toBe(1)
})

test('the first word has the field to itself', async () => {
  const chat = await small(true)
  await chat.hears('open')
  expect([composer().voice.waits(), chat.field()?.state.readOnly]).toEqual([false, true])
})

test('a paste or an input method shuts one that waits before its words come, in a question too', async () => {
  for (const how of ['paste', 'compositionstart', 'beforeinput', 'drop'] as const)
    for (const asks of [false, true]) {
      const chat = await small(true)
      if (asks) await chat.draws('running', true)
      expect([how, composer().voice.waits()]).toEqual([how, true])
      await act(async () => {
        document.body.dispatchEvent(new page.Event(how, { bubbles: true }) as never)
      })
      expect([how, asks, composer().voice.phase]).toEqual([how, asks, 'idle'])
    }
})

/** Whether the page has the keys, as the person goes to another app and comes back. */
let hasKeys = true
document.hasFocus = () => hasKeys
const goes = (back: boolean) =>
  act(async () => {
    hasKeys = back
    page.dispatchEvent(new page.Event(back ? 'focus' : 'blur'))
  })

test('in a chat an answer is listened after once, and one that came elsewhere as they are back', async () => {
  const chat = await small(false, true)
  expect(chat.starts()).toBe(0)
  await chat.draws('running')
  await goes(false)
  await chat.draws('idle')
  expect(chat.starts()).toBe(0)
  await goes(true)
  expect([chat.starts(), composer().voice.waits()]).toEqual([1, true])
  // They left before a word: it waits for them.
  await goes(false)
  expect(composer().voice.phase).toBe('idle')
  await goes(true)
  expect(chat.starts()).toBe(2)
  await act(async () => composer().voice.cancel())
  await goes(false)
  await goes(true)
  expect(chat.starts()).toBe(2)
})

test('in a chat thanks ends the talk and is no message, till the next answer', async () => {
  const chat = await small(false, true)
  await chat.draws('running')
  await chat.draws('idle')
  await chat.says('Thanks')
  expect([chat.prompts(), chat.starts(), composer().voice.phase]).toEqual([[], 1, 'idle'])
  await chat.draws('running')
  await chat.draws('idle')
  expect(chat.starts()).toBe(2)
})

test('over a question Escape drops what is said and refuses nothing; any other key shuts one that waits', async () => {
  const chat = await small(true)
  await chat.draws('running', true)
  await chat.hears('and what')
  await press('Escape')
  expect([composer().voice.phase, said]).toEqual(['idle', []])
  await chat.draws('running')
  await chat.draws('running', true)
  expect(composer().voice.waits()).toBe(true)
  await press('Shift')
  expect(composer().voice.waits()).toBe(true)
  await press('ArrowDown')
  expect(composer().voice.phase).toBe('idle')
})

test('a microphone that cannot be had is told once, not after each answer', async () => {
  const chat = await small(true)
  await chat.ends()
  for (const state of ['running', 'idle'] as const) await chat.draws(state)
  await chat.ends()
  expect([chat.starts(), fell]).toEqual([2, ['silent']])
  // Asked for by a press it is told again.
  await act(async () => composer().voice.start())
  await chat.ends()
  expect(fell).toEqual(['silent', 'silent'])
})

test('with the keyboard chosen it opens for a press alone, and sends nothing by itself', async () => {
  setPreference('talksBy', 'keyboard')
  const chat = await small(true)
  expect(chat.starts()).toBe(0)
  await act(async () => composer().voice.start())
  await act(async () => Bun.sleep(PAUSE_MS))
  expect(chat.types().at(-1)).toBe('voice.start')
})

test('over another app an answer is listened after with no keys, until they type in that app', async () => {
  const chat = await small(true)
  await chat.says('Fix it')
  await goes(false)
  await chat.draws('running')
  await chat.draws('idle')
  expect([chat.starts(), composer().voice.waits()]).toEqual([2, true])
  chat.goesAside(true)
  await chat.draws('idle')
  expect([chat.starts(), composer().voice.phase]).toEqual([2, 'idle'])
  // They come to the window: it was owed to them.
  await goes(true)
  expect([chat.starts(), composer().voice.waits()]).toEqual([3, true])
})

test('who speaks may type or point in the app under the window', async () => {
  const chat = await small(true)
  await chat.hears('put it')
  await goes(false)
  chat.goesAside(true)
  await chat.draws('idle')
  expect(composer().voice.phase).toBe('listening')
  await goes(true)
})

const acts = () =>
  act(async () => {
    document.body.dispatchEvent(new page.Event('click', { bubbles: true }) as never)
    await Bun.sleep(5)
  })

test('under a dialog of the small window nothing is listened after either', async () => {
  const chat = await small(true)
  const dialog = document.createElement('div')
  dialog.setAttribute('aria-modal', 'true')
  document.body.append(dialog)
  await acts()
  expect([chat.starts(), composer().voice.phase]).toEqual([1, 'idle'])
  dialog.remove()
  await acts()
  expect([chat.starts(), composer().voice.waits()]).toEqual([2, true])
})
