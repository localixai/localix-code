/**
 * The window over other apps as it is used: a chat made ahead, a message that goes as it was written, and the
 * app a session was begun over.
 */
import { expect, test } from 'bun:test'

import { SpotSessions } from '../src/spot/spot-session.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { machine, NOW, opened, says, shell } from './support/spot.ts'

test('a session is ready before the window opens, with what is open', () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port)
  tell({ kind: 'now', now: NOW })
  expect(at.of('session.new')).toEqual([
    {
      type: 'session.new',
      harness: 'codex' as never,
      cwd: '/w/shop',
      prompt: null,
      model: null,
      start: { options: NOW.options },
    },
  ])
  at.answer()
  tell(opened())
  expect(String(talk.state().session)).toBe('s1')
  // Another project is open by the next time: the one made ahead is taken back for its own.
  tell({ kind: 'closed' })
  tell({ kind: 'now', now: { ...NOW, folder: '/w/other' } })
  expect(at.of('session.delete')).toHaveLength(1)
  expect(at.of('session.new').at(-1)).toMatchObject({ cwd: '/w/other' })
})

test('a message goes as it was written, with nothing of the app beside it', async () => {
  const at = machine()
  const { port, tell, called } = shell()
  const talk = new SpotTalk(at.store, port)
  tell(opened())
  at.answer()
  await says(talk, 'Run the tests')
  expect(at.of('prompt')).toMatchObject([
    { session: 's1', parts: [{ kind: 'text', text: 'Run the tests' }] },
  ])
  expect(called).toEqual([])
})

test('localixd gone and back, the sessions are those there were', () => {
  const at = machine()
  const sessions = new SpotSessions(at.store, () => undefined)
  sessions.open(NOW, null)
  at.answer()
  at.goes('stopped')
  at.goes('ready')
  expect(String(sessions.current())).toBe('s1')
  expect(at.of('session.new')).toHaveLength(1)
})

test('another agent’s model picked here is the window’s, and no chat is made', () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port)
  tell(opened())
  at.answer()
  const from = talk.state().session
  if (from === null) throw new Error('no session')
  const model = { from, option: 'model', value: 'claude/fast' }
  const harness = 'claude' as never
  talk.post({ type: 'session.new', harness, cwd: null, prompt: null, model })
  expect(at.of('session.new').at(-1)).toMatchObject({
    harness: 'claude',
    model: null,
    start: { options: [{ option: 'model', value: 'claude/fast' }] },
  })
})

test('an agent that is done by the time the page hears of it is not waited for', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port)
  tell(opened())
  at.answer()
  await says(talk)
  expect(talk.state().starting).toBe(true)
  const asked = { echo: 'k1', parts: [] }
  at.tells('s1', { items: [asked] as never })
  expect(talk.state().starting).toBe(true)
  at.tells('s1', { items: [asked, { markdown: 'the cat' }] as never })
  expect(talk.state().starting).toBe(false)
})

test('a session begun over an app is that app’s, and goes along; one of Localix Code’s own is not', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port)
  tell(opened())
  at.answer()
  await says(talk)
  const app = { id: 'com.apple.mail', name: 'Mail' }
  const from = { type: 'session.app', session: 's1', app, picture: 'aGk=' } as const
  expect(at.of('session.app')).toMatchObject([from])
  // Said once while it stays there.
  at.lists([{ id: 's1', app }])
  at.tells('s1', { items: [{}] as never })
  await says(talk)
  expect(at.of('session.app')).toHaveLength(1)
  at.lists([{ id: 's1', app: { id: 'com.apple.Notes', name: 'Notes' } }])
  await says(talk)
  expect(at.of('session.app')).toHaveLength(2)
  at.lists([{ id: 's1' }])
  await says(talk)
  expect(at.of('session.app')).toHaveLength(2)
})
