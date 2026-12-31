/**
 * What an answer in the window over other apps ends in: a text put into the app, which the window is
 * out of sight for and comes back from where it did not go in, and an idea kept for the project.
 */
import { afterEach, expect, test } from 'bun:test'

import { setPreference } from '../src/lib/preferences.ts'
import type { Idea } from '../src/spot/idea.ts'
import type { SpotPut } from '../src/spot/spot-port.ts'
import { SpotTalk } from '../src/spot/spot-talk.ts'
import { machine, opened, presses, says, shell, turns } from './support/spot.ts'

afterEach(() => setPreference('keepIdeas', false))

test('a text that was not put in brings the window back; one opened meanwhile is left alone', async () => {
  const at = machine()
  const { port, tell, called } = shell()
  const waits: ((put: SpotPut) => void)[] = []
  const put = () => new Promise<SpotPut>((done) => void waits.push(done))
  const talk = new SpotTalk(at.store, { ...port, put }, () => ['en'])
  const open = () => tell(opened())
  open()
  talk.puts.put('the cat', 'instead')
  // The shell has it out of sight, and shows it only as it is told its size anew.
  expect(talk.state().putting).toBe(true)
  waits[0]?.({ kind: 'copied', why: 'Copied instead.' })
  await turns()
  expect(talk.state()).toMatchObject({ stage: 'open', putting: false, note: 'Copied instead.' })
  talk.puts.put('the cat', 'instead')
  open()
  waits[1]?.({ kind: 'done' })
  await turns()
  expect(talk.state()).toMatchObject({ stage: 'open', putting: false, note: null })
  expect(called).not.toContain('folds')
})

test('a text put in leaves; an idea is kept only where the person has it on, and undone', async () => {
  const at = machine()
  const { port, tell, called } = shell()
  const talk = new SpotTalk(at.store, port, () => ['en'])
  tell(opened())
  at.answer()
  expect(await (await says(at, talk))()).not.toContain('IDEA:')
  const thought = {
    category: 'feature',
    priority: 'P2',
    area: '',
    title: 'Dark',
    thought: 'Asked.',
  }
  talk.puts.idea(thought as Idea)
  await turns()
  // Nobody asked for one: an answer that brings it all the same writes nothing.
  expect(talk.state().kept).toBeNull()
  setPreference('keepIdeas', true)
  expect(await (await presses(at, talk, 'fix'))()).not.toContain('IDEA:')
  expect(await (await says(at, talk))()).toContain('IDEA:')
  talk.puts.idea(thought as Idea)
  await turns()
  expect(talk.state().kept?.title).toBe('Dark')
  talk.puts.undo()
  talk.puts.put('the cat', 'instead')
  await turns()
  // Something was asked here, so the talk keeps its hold on the app.
  expect(called.slice(-3)).toEqual([
    'unkeep /w/shop/ideas/2026-12/27-a.md',
    'put instead the cat',
    'folds',
  ])
  expect(talk.state().stage).toBe('gone')
})
