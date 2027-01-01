/**
 * The window over other apps stands with a chat of Localix Code's: the one that is open there, until
 * another is gone to or begun here, or something else is opened there. Come back to Localix Code, the person
 * has the chat they were at.
 */
import { expect, test } from 'bun:test'

import { NEW_CHAT_DRAFT } from '../src/workspace/new-work.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { MAIL, machine, NOW, opened, says, shell } from './support/spot.ts'
import { named, turn } from './support/spot-begun.ts'

const CHATS = [
  { id: 'c1', cwd: '/w/shop' },
  { id: 'c2', cwd: '/w/atlas' },
]

function window() {
  const at = machine()
  const sh = shell()
  const talk = new SpotTalk(at.store, sh.port)
  at.lists(CHATS)
  /** Opened, as `session` is open in Localix Code. */
  const over = (session: string | null, app = MAIL, opening = 1) =>
    sh.tell({ ...opened(app, opening), now: { ...NOW, session } })
  const now = () => talk.state().session
  return { ...at, ...sh, talk, over, now: () => String(now()) }
}

test('it opens with the chat that is open there, and asks in that one', async () => {
  const { over, now, of, opens, talk } = window()
  over('c1')
  expect(now()).toBe('c1')
  expect(of('session.open')).toMatchObject([{ id: 'c1', cwd: '/w/shop' }])
  opens('c1')
  await says(talk)
  expect(of('prompt')).toMatchObject([{ session: 'c1' }])
})

test('with a new chat open there it has a new one, in its folder and of its agent and model', () => {
  const { over, now, of, answer } = window()
  over(null)
  expect(of('session.new')).toMatchObject([
    { cwd: '/w/shop', harness: 'codex', start: { options: NOW.options } },
  ])
  answer()
  expect(now()).toBe('s1')
})

test('another chat picked here stays the one, until something else is opened there', () => {
  const { over, now, talk } = window()
  over('c1')
  talk.pick('c2')
  expect([now(), talk.state().now?.folder]).toEqual(['c2', '/w/atlas'])
  talk.leave()
  over('c1', named('Slack'), 2)
  expect(now()).toBe('c2')
  talk.leave()
  over('c2', MAIL, 3)
  talk.leave()
  over('c1', MAIL, 4)
  expect(now()).toBe('c1')
})

test('a new one begun here keeps the agent, the model and the folder of the chat before', () => {
  const { over, now, talk, of, answer } = window()
  over('c2')
  talk.anew()
  expect(of('session.new').at(-1)).toMatchObject({ harness: 'codex', cwd: '/w/shop' })
  answer()
  expect(now()).toBe('s1')
  // The one written in last is one press away.
  talk.before()
  expect(now()).toBe('c1')
})

test('back in Localix Code, it shows the chat they were at, and the window goes to its place there', async () => {
  const { over, talk, called, tell, tells, opens } = window()
  over('c1')
  opens('c1')
  await says(talk)
  tells('c1', turn('idle'))
  tell({ kind: 'home' })
  expect(called).toContain('home c1 /w/shop')
  // The shell shuts it once it is there.
  tell({ kind: 'closed' })
  expect(talk.state().stage).toBe('gone')
})

test('a chat taken back to Localix Code at work is no more of the stack here: it is read there', async () => {
  const { over, talk, tell, tells, opens } = window()
  over('c1')
  opens('c1')
  await says(talk)
  tells('c1', turn('running'))
  tell({ kind: 'home' })
  tell({ kind: 'closed' })
  expect(talk.state().works).toEqual([])
  tells('c1', turn('idle'))
  // Folded with an agent at work, it is one of the stack, until the person has it there.
  over('c2')
  opens('c2')
  await says(talk)
  tells('c2', turn('running'))
  talk.leave()
  expect(talk.state().works.map(({ session }) => String(session))).toEqual(['c2'])
  tell({ kind: 'home' })
  expect(talk.state().works).toEqual([])
})

test('by its own menu it has Localix Code come in front', () => {
  const { over, talk, called } = window()
  over('c2')
  talk.goesHome()
  expect(called).toContain('home c2 /w/atlas front')
})

test('a new chat nothing was asked in goes nowhere: the window folds', () => {
  const { over, talk, called, tell, answer } = window()
  over(null)
  answer()
  tell({ kind: 'home' })
  expect(called.filter((each) => each.startsWith('home'))).toEqual([])
  expect(talk.state().stage).toBe('gone')
})

test('a new chat with words in it goes along, and Localix Code shows its new one', () => {
  const { over, talk, called, tell, answer, writes } = window()
  over(null)
  answer()
  writes(NEW_CHAT_DRAFT, 'half a thought')
  tell({ kind: 'home' })
  expect(called.filter((each) => each.startsWith('home'))).toEqual(['home null /w/shop'])
  // It is on its way there, and is not put away before.
  expect(talk.state().stage).toBe('open')
})

test('with nothing written the button brings Localix Code as it was left', () => {
  const { over, talk, called } = window()
  over('c1')
  talk.anew()
  talk.goesHome()
  expect(called).toContain('home c1 /w/shop front')
})

test('one gone to here and folded is what Localix Code shows as they come back to it', () => {
  const { over, talk, called, tell } = window()
  over('c1')
  talk.pick('c2')
  talk.leave()
  tell({ kind: 'home' })
  expect(called).toContain('home c2 /w/atlas')
})

test('a chat that is deleted there is gone here', () => {
  const { over, now, opens, closes, lists, answer } = window()
  over('c1')
  opens('c1')
  closes('c1')
  lists([{ id: 'c2' }])
  answer()
  expect(now()).toBe('s1')
})

const ELSEWHERE = { ...NOW, project: '/w/atlas', folder: '/w/atlas' }

test('one made for the project before goes, and one of this project comes', () => {
  const { over, now, tell, of, answer } = window()
  over(null)
  tell({ kind: 'closed' })
  tell({ ...opened(MAIL, 2), now: ELSEWHERE })
  // The one on its way is still of the project before.
  answer()
  expect(now()).toBe('null')
  expect(of('session.delete')).toMatchObject([{ id: 's1' }])
  expect(of('session.new').at(-1)).toMatchObject({ cwd: '/w/atlas' })
  answer()
  expect(now()).toBe('s2')
})

test('what is written for a new chat stays as something is asked in another', async () => {
  const { over, talk, opens, writes, written } = window()
  over('c1')
  opens('c1')
  writes(NEW_CHAT_DRAFT, 'an idea for later')
  await says(talk)
  expect(written(NEW_CHAT_DRAFT)).toBe('an idea for later')
})
