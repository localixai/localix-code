/**
 * One program at a time: what is done, printed and asked is of the program that began it, however late it comes back; one that was ended does nothing more, whatever has begun since; and what
 * one has named the next goes on with as its own.
 */
import { expect, test } from 'bun:test'

import { chatApp, programsOver } from '../support/chat-app.ts'
import { notesApp } from '../support/notes-app.ts'

/** Fifty times as fast as the clock on the wall. */
const FAST = 50
const clock = {
  now: () => performance.now() * FAST,
  date: Date.now,
  rest: (ms: number) => new Promise((done) => void setTimeout(done, ms / FAST)),
}

test('one that was ended and comes back late does nothing in the next', async () => {
  const { app, state } = chatApp()
  const { run, programs } = programsOver({ Chats: app }, { clock })
  // It sleeps past the time that is given it to end in.
  const first = run("sleep(9); print('from the ' + 'first'); click('Anna')")
  await clock.rest(200)
  await programs.call({ stop: true })
  const second = await run("sleep(8); print('from the second')")
  expect(second.report).toContain('from the second')
  expect(second.report).not.toContain('from the first')
  await clock.rest(3000)
  expect(state.acts).toEqual([])
  expect((await first).report).not.toContain('from the first')
})

test('one that was ended and comes back late leaves the next one its names as they are', async () => {
  const { app } = chatApp()
  const fast = {
    now: () => performance.now() * 500,
    date: Date.now,
    rest: (ms: number) => new Promise((done) => void setTimeout(done, ms / 500)),
  }
  const { run } = programsOver({ Chats: app }, { clock: fast })
  await run("let who = 'nobody'")
  // Its call is answered while it goes on; the next program ends it, and is itself over before the sleep is.
  const first = await run(
    "var where = 'first'; who = 'Anna'; let when = 'then'; " + 'sleep(28); '.repeat(4),
  )
  expect(first.report).toStartWith('The program still runs')
  await run("var where = 'second'; let when = 'now'; who = 'Boris'")
  await fast.rest(40_000)
  expect((await run('print(who, where, when)')).report).toEndWith('Boris second now')
})

test('one that was ended while it looked for a thing does not press it as it comes', async () => {
  const { app, state } = chatApp()
  const shown = { late: false }
  const { run, programs } = programsOver(
    {
      Chats: {
        ...app,
        tree: () => [...app.tree(), ...(shown.late ? [{ r: 'button', n: 'Late', e: 'e77' }] : [])],
      },
    },
    { clock },
  )
  const first = run("click('Late')")
  await clock.rest(500)
  const ended = programs.call({ stop: true })
  shown.late = true
  await ended
  await first
  await clock.rest(3000)
  expect(state.acts).toEqual([])
})

test('what one has named the next goes on with, and is told of it', async () => {
  const { app, state } = chatApp()
  const notes = notesApp()
  const questions: string[] = []
  const { run } = programsOver(
    { Chats: app },
    { commands: notes.port, asks: async (question) => questions.push(question) > 0 },
  )
  await run(
    "const chats = open('Chats'); const rows = all('row'); const notes = Application('Notes'); const trip = notes.notes.byName('Trip')",
  )
  const { report, missed } = await run(
    "rows[1].click(); print(chats.one('heading').name, trip.body()); trip.delete({ asks: 'Delete it?' }); notes.notes.length",
  )
  expect([missed, report]).toEqual([false, 'Boris hotel\n2'])
  expect(state.acts).toEqual(['click e11'])
  expect(questions).toEqual(['Delete it?\ndelete the note “Trip” in Notes'])
})
