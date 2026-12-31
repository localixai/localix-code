/**
 * The window over other apps as it is used: a chat made ahead, a button's press
 * as its message with the app as its chip, the chip's text written as the message goes, and all of
 * it gone when it is left for good.
 */
import { afterEach, expect, test } from 'bun:test'

import { setPreference } from '../src/lib/preferences.ts'
import { SpotSessions } from '../src/spot/spot-session.ts'
import type { Look } from '../src/spot/spot-port.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { LOOK, machine, NOW, opened, shell, turns } from './support/spot.ts'

afterEach(() => setPreference('keepIdeas', false))

test('a session is ready before the window opens, with what is open', () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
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

test('a button is a message with the app as its chip, pressed too soon or not', async () => {
  const at = machine()
  const { port, tell, called } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  talk.press('fix')
  expect(at.of('prompt')).toEqual([])
  at.answer()
  await turns()
  expect(at.of('prompt')).toMatchObject([
    {
      session: 's1',
      parts: [
        { kind: 'ref', ref: { kind: 'view', at: 'fix', label: 'Mail: Cats' } },
        { kind: 'text', text: ' Fix' },
      ],
    },
  ])
  // Its chip's text: the lines by their numbers, and nothing of the window that Fix has no use for.
  const brief = await talk.view('fix')
  expect(brief).toContain('1| teh cat')
  expect(brief).not.toContain('Do you like it?')
  expect(called).toEqual([])
})

test('over an app that has not told of itself it opens by the app’s name, and takes the rest as it comes', async () => {
  const at = machine()
  const late: Look = {
    text: '',
    window: '',
    late: true,
    spot: { ...LOOK.spot, window: { title: '', file: null, address: null }, path: [], fields: 0 },
  }
  const comes = Promise.withResolvers<Look | null>()
  const { port, tell, called } = shell()
  const talk = new SpotTalk(
    at.store,
    { ...port, again: async (desk, any) => (called.push(`again ${desk} ${any}`), comes.promise) },
    () => ['en'],
  )
  tell(opened(late, 4))
  at.answer()
  expect(talk.state()).toMatchObject({ stage: 'open', desk: 4, look: late })
  expect(called).toContain('again 4 true')
  // Asked before the app has told: the message waits for what the person sees there.
  const brief = talk.view('own')
  comes.resolve(LOOK)
  expect(await brief).toContain('teh cat')
  expect(talk.state().look).toEqual(LOOK)
})

test('what an app tells late is not of a window that was left or opened elsewhere by then', async () => {
  const at = machine()
  const late: Look = { ...LOOK, text: '', window: '', late: true }
  const looks: PromiseWithResolvers<Look | null>[] = []
  const { port, tell } = shell()
  const again = () => {
    const comes = Promise.withResolvers<Look | null>()
    looks.push(comes)
    return comes.promise
  }
  const talk = new SpotTalk(at.store, { ...port, again }, () => ['en'])
  tell(opened(late, 4))
  at.answer()
  tell(opened(late, 5))
  looks[0]?.resolve({ ...LOOK, text: 'of the first' })
  await turns()
  expect(talk.state()).toMatchObject({ desk: 5, look: late })
  tell({ kind: 'closed' })
  looks[1]?.resolve(LOOK)
  await turns()
  expect(talk.state().look).toBeNull()
  // One that never tells leaves the window as it is.
  tell(opened(late, 6))
  looks[2]?.resolve(null)
  await turns()
  expect(talk.state()).toMatchObject({ stage: 'open', desk: 6, look: late })
})

test('one’s own words take the window’s text, once while it stays the same', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  const first = await talk.view('own')
  expect(first).toContain('Do you like it?')
  expect(first).toContain('writes to you from Localix Wing')
  const second = await talk.view('own')
  expect(second).not.toContain('Do you like it?')
  expect(second).not.toContain('writes to you from Localix Wing')
  expect(second).toContain('teh cat')
})

test('a text written for them is told what the project has, once; a corrected one is not', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  expect(await talk.view('fix')).not.toContain('prices.md')
  const reply = await talk.view('reply')
  expect(reply).toContain('<project-files>\nprices.md\n</project-files>')
  expect(reply).toContain('Before you write')
  expect(await talk.view('reply')).not.toContain('prices.md')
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
  const talk = new SpotTalk(at.store, port, () => ['en'])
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

test('a picture goes with the words for what has none', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  talk.press('describe')
  await turns()
  const [prompt] = at.of('prompt')
  expect(prompt && 'parts' in prompt ? prompt.parts?.at(-1) : null).toMatchObject({
    kind: 'image',
    mime: 'image/jpeg',
  })
})

test('an agent that is done by the time the page hears of it is not waited for', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  talk.press('fix')
  await turns()
  expect(talk.state().starting).toBe(true)
  const asked = { echo: 'k1', parts: [] }
  at.tells('s1', { items: [asked] as never })
  expect(talk.state().starting).toBe(true)
  at.tells('s1', { items: [asked, { markdown: 'the cat' }] as never })
  expect(talk.state().starting).toBe(false)
})

/** Words of the person's own were asked, and the answer has a text for the app. */
async function answered(puts: Parameters<typeof shell>[2]) {
  const at = machine()
  const page = { ...LOOK, text: '', spot: { ...LOOK.spot, path: [] } }
  const sh = shell(() => LOOK, undefined, puts)
  const talk = new SpotTalk(at.store, sh.port, () => ['en'])
  sh.tell(opened(page))
  at.answer()
  const session = talk.state().session ?? ('' as never)
  const parts = [{ kind: 'text', text: 'a post about cats' }] as const
  talk.post({ type: 'prompt', session, key: 'k' as never, parts })
  await turns()
  const said = { id: 'a1', markdown: 'Title:\n```insert\nCats\n```', subagent: null }
  const items = [{ echo: 'k', parts: [] }, said] as never
  at.tells('s1', { items, turn: { state: 'running' } as never })
  at.tells('s1', { turn: { state: 'idle' } as never })
  return { ...sh, talk, insert: () => talk.post({ type: 'code.insert', text: 'Cats' } as never) }
}

test('a text of an answer goes where the person clicks for it, and the window waits there', async () => {
  const at = await answered(() => ({ kind: 'done' }))
  at.tell({ kind: 'touched', desk: 1 })
  await turns()
  expect([at.talk.state().stage, at.talk.state().asked]).toEqual(['open', 'own'])
  at.insert()
  await turns()
  expect(at.called).toContain('put here Cats')
})

test('with no field there the window says what to do, and stays', async () => {
  const at = await answered(() => ({ kind: 'nowhere' }))
  at.insert()
  await turns()
  expect(at.talk.state()).toMatchObject({
    stage: 'open',
    note: 'Copied. Click where it goes, then press Insert.',
  })
})

test('a session begun over an app is that app’s, and goes along; one of Localix Code’s own is not', async () => {
  const at = machine()
  const { port, tell } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  talk.press('fix')
  await turns()
  const app = { id: 'com.apple.mail', name: 'Mail' }
  const from = { type: 'session.app', session: 's1', app, picture: 'aGk=' } as const
  expect(at.of('session.app')).toMatchObject([from])
  // Said once while it stays there.
  at.lists([{ id: 's1', app }])
  at.tells('s1', { items: [{}] as never })
  talk.press('fix')
  await turns()
  expect(at.of('session.app')).toHaveLength(1)
  at.lists([{ id: 's1', app: { id: 'com.apple.Notes', name: 'Notes' } }])
  talk.press('fix')
  await turns()
  expect(at.of('session.app')).toHaveLength(2)
  at.lists([{ id: 's1' }])
  talk.press('fix')
  await turns()
  expect(at.of('session.app')).toHaveLength(2)
})
