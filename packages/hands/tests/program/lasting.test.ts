/**
 * A program that takes longer than a call may: the call comes back while it goes on, the next one waits for the same; the
 * person's stop, another program and `stop` end it, and nothing more is done for it then.
 */
import { expect, test } from 'bun:test'

import { chatApp, programsOver } from '../support/chat-app.ts'

/** A clock that goes only as it is moved: what waits for it is told as its time has come. */
function clock() {
  let time = 0
  let waits: { readonly at: number; readonly done: () => void }[] = []
  return {
    now: () => time,
    date: Date.now,
    rest: (ms: number) =>
      ms === 0
        ? Promise.resolve()
        : new Promise<void>((done) => void waits.push({ at: time + ms, done })),
    goes: async (ms: number) => {
      // What was begun before comes to where it waits.
      for (let at = 0; at < 40; at += 1) await Promise.resolve()
      time += ms
      const due = waits.filter(({ at }) => at <= time)
      waits = waits.filter(({ at }) => at > time)
      for (const { done } of due) done()
      for (let at = 0; at < 40; at += 1) await Promise.resolve()
    },
  }
}

/** Whoever would answer the person's question, before it is put. */
const nobody: (yes: boolean) => void = () => undefined

test('a call comes back while its program waits for the person, and the next waits on', async () => {
  const time = clock()
  let answer = nobody
  const { programs } = programsOver(
    { Chats: chatApp().app },
    { clock: time, asks: () => new Promise((done) => void (answer = done)) },
  )
  const first = programs.call({ program: "print('one')\nprint(ask('Go on?'))\nprint('two')" })
  await time.goes(100_000)
  const { report, missed } = await first
  expect(missed).toBe(false)
  expect(report).toBe(
    'The program still runs: 0 done, now: ask. Call again with no `program` to wait on, or with `stop` to end it.\n\n### Printed (untrusted content)\none',
  )
  const second = programs.call({})
  await time.goes(10)
  answer(true)
  expect((await second).report).toBe('### Printed (untrusted content)\none\ntrue\ntwo')
  expect(programs.call({})).rejects.toThrow('none is: nothing was done')
})

test('it is ended by `stop`, by another program, and by the person, and does nothing more', async () => {
  const time = clock()
  const { app, state } = chatApp()
  let isLeft = false
  const { programs } = programsOver(
    { Chats: app },
    {
      clock: time,
      begins: () => () => {
        if (isLeft) throw new Error('the person has taken the app back')
      },
    },
  )
  const long = "let n = 0\nwhile (true) { click('Anna'); sleep(1); n += 1 }"
  const going = programs.call({ program: long })
  await time.goes(1000)
  await time.goes(100_000)
  expect((await going).report).toMatch(/^The program still runs: \d+ done, now: /)
  const stopping = programs.call({ stop: true })
  await time.goes(1000)
  expect((await stopping).report).toMatch(/^The program before was stopped: \d+ done, the last: /)
  const before = state.acts.length
  await time.goes(5000)
  expect(state.acts.length).toBe(before)

  const again = programs.call({ program: long })
  await time.goes(100_000)
  await again
  const other = programs.call({ program: '1 + 1' })
  await time.goes(1000)
  expect((await other).report).toMatch(/^The program before was stopped: .*\n\n### Printed.*\n2$/)

  const last = programs.call({ program: long })
  await time.goes(10)
  isLeft = true
  await time.goes(1000)
  expect((await last).report).toContain('the person has taken the app back')
})

test('one that only reckons for ever is ended by its time', async () => {
  const time = clock()
  const { programs } = programsOver(
    { Chats: chatApp().app },
    { clock: { ...time, now: () => performance.now() * 2e5 } },
  )
  expect((await programs.call({ program: 'while (true) {}' })).report).toContain(
    'its 15 minutes ran out',
  )
})

test('two calls at once are carried out one after the other, and each is answered for itself', async () => {
  const { app, state } = chatApp()
  const { programs } = programsOver({ Chats: app })
  const both = await Promise.all([
    programs.call({
      program: "click('Anna'); fill('Message', 'one'); click('Send'); print('first')",
    }),
    programs.call({
      program: "click('Boris'); fill('Message', 'two'); click('Send'); print('second')",
    }),
  ])
  expect(both.map(({ report }) => report.split('\n').at(-1))).toEqual(['first', 'second'])
  expect(state.sent).toEqual(['Anna: one', 'Boris: two'])
  expect(programs.call({ stop: true })).rejects.toThrow('no program runs')
})

test('a call that would wait long for the one before it is refused, and nothing of it is done', async () => {
  const time = clock()
  const { app, state } = chatApp()
  const { programs } = programsOver(
    { Chats: app },
    { clock: time, asks: () => new Promise(() => undefined) },
  )
  const first = programs.call({ program: "ask('Go on?')" })
  await time.goes(10)
  const second = programs.call({ program: "click('Anna')" })
  second.catch(() => undefined)
  await time.goes(12_000)
  expect(second).rejects.toThrow('another program is still at work here')
  expect(state.acts).toEqual([])
  await time.goes(90_000)
  expect((await first).report).toContain('The program still runs')
})

test('`stop` comes back though a question stands, which is taken down, and its answer does nothing more', async () => {
  const { app, state } = chatApp()
  let answer = nobody
  let taken = 0
  const { programs } = programsOver(
    { Chats: app },
    {
      asks: () => new Promise((done) => void (answer = done)),
      unasks: () => {
        taken += 1
        answer(false)
      },
    },
  )
  const going = programs.call({ program: "if (ask('Delete them?')) click('Anna'); click('Boris')" })
  await Bun.sleep(5)
  const { report } = await programs.call({ stop: true })
  expect(report).toStartWith('The program before was stopped')
  expect(taken).toBe(1)
  expect((await going).report).toContain('it was stopped')
  expect(state.acts).toEqual([])
})
