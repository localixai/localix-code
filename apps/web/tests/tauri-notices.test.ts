/**
 * The system's notices as the page hears them from the shell: a press leads to its event, an
 * answer is told whole to whoever follows it, what is not an answer is told to nobody, and
 * nothing is heard once stopped, even when the stop came before the shell began to listen.
 */
import { expect, test } from 'bun:test'

import { pressOf, tauriNotices } from '../src/host/platform/tauri-notices.ts'

function shell() {
  const hearers = new Map<string, (payload: unknown) => void>()
  const fired: string[] = []
  const warned: string[] = []
  const notices = tauriNotices({
    tell: () => Promise.reject(new Error('no plugin')),
    work: null,
    listen: async (name, heard) => {
      hearers.set(name, heard)
      return () => void hearers.delete(name)
    },
    fired: (key) => fired.push(key),
    warn: (text) => warned.push(text),
  })
  return { notices, hearers, fired, warned }
}

const ANSWER = { key: 'chat:s1:ask', answer: 'allow', ask: 't1\nRun?', text: null }

test('a press leads to its event, and a shell that refuses is said, not thrown', async () => {
  const { notices, hearers, fired, warned } = shell()
  hearers.get('notice')?.('chat:s1:ask')
  hearers.get('notice')?.({ odd: true })
  expect(fired).toEqual(['chat:s1:ask'])
  notices.tell([])
  await Promise.resolve()
  await Promise.resolve()
  expect(warned).toHaveLength(1)
})

test('an answer is told whole until stopped', async () => {
  const { notices, hearers, warned } = shell()
  const heard: unknown[] = []
  const stop = notices.answered?.((press) => heard.push(press))
  hearers.get('notice-answer')?.(ANSWER)
  hearers.get('notice-answer')?.({ ...ANSWER, answer: 'format the disk' })
  expect(heard).toEqual([ANSWER])
  expect(warned).toHaveLength(1)
  await Promise.resolve()
  stop?.()
  expect(hearers.has('notice-answer')).toBe(false)
})

test('a stop before the shell listens leaves nothing listening', async () => {
  const { notices, hearers } = shell()
  notices.answered?.(() => undefined)()
  await Promise.resolve()
  await Promise.resolve()
  expect(hearers.has('notice-answer')).toBe(false)
})

test('an answer missing its parts is read with none of them', () => {
  expect(pressOf({ key: 'chat:s1:reply', answer: 'reply', text: 'Go on' })).toEqual({
    key: 'chat:s1:reply',
    answer: 'reply',
    ask: null,
    text: 'Go on',
  })
  expect(pressOf('chat:s1:reply')).toBeNull()
  expect(pressOf({ answer: 'reply' })).toBeNull()
})
