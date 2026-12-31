/**
 * An agent's program in an app of the person's: what it does there in one call, what it finds and by what words, what it is
 * told, and that it stops where something is not as it said.
 */
import { expect, test } from 'bun:test'

import { chatApp, programsOver } from '../support/chat-app.ts'

test('all of a task is one call, and the window it ends in is its answer', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  const {
    report,
    state: shown,
    missed,
  } = await run(
    "fill('Search', 'boris')\nclick('Boris')\nfill('Message', 'See you at 7')\nclick('Send')",
  )
  expect(missed).toBe(false)
  expect(state.sent).toEqual(['Boris: See you at 7'])
  expect(report).toBe('Done: 4.')
  expect(shown).toContain('- heading "Boris"')
})

test('what it prints, or comes to, is its answer, and then no window is told', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  expect(
    await run(
      "print('chats:', all('row').length)\nall('row').map((row) => row.name.split(' | ')[0])",
    ),
  ).toMatchObject({
    report: 'chats: 4\nAnna\nBoris\nAnna Smith\nClara',
    state: null,
  })
  expect((await run("one('Boris')")).report).toBe('row "Boris | last of Boris" [e11]')
})

test('things are found by a role, words, a pattern, and by several of these at once', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  const names = async (what: string) =>
    (await run(`all(${what}).map((one) => one.name).join('; ')`)).report
  expect(await names("'button'")).toBe('Pin')
  expect(await names("'rows'")).toContain('Clara')
  expect(await names("'anna'")).toBe('Anna | last of Anna; Anna Smith | last of Anna Smith')
  expect(await names('/^Anna \\|/')).toBe('Anna | last of Anna')
  expect(await names("{ role: 'row', name: 'smith' }")).toBe('Anna Smith | last of Anna Smith')
  expect(await names("{ role: 'field' }")).toBe('Search')
  expect(
    (
      await run(
        "click('Clara')\nreturn [one({ role: 'row', selected: true }).name, one('switch').on, has('Mute'), has('Nobody')]",
      )
    ).report,
  ).toBe('Clara | last of Clara\nfalse\ntrue\nfalse')
  expect((await run("one({ rol: 'row' })")).report).toContain(
    'a thing is asked for by role, name, text, in',
  )
})

test('what stands in a thing is found in it, and it is acted on itself', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  await run(
    "for (const row of all('row')) if (row.text.includes('Boris')) row.click()\none('Mute').click()",
  )
  expect([state.open, state.muted, state.acts]).toEqual(['Boris', true, ['click e11', 'click e5']])
  expect((await run("one('Clara').one('button').name")).report).toBe('Pin')
  expect((await run("const heading = one('heading')\nheading.click()")).report).toContain(
    'is only read: nothing is done with it',
  )
})

test('a window is read once for all that is asked of it, and again after something was done', async () => {
  const { run, told } = programsOver({ Chats: chatApp().app })
  await run("has('Anna') && has('Boris') && all('row').length && one('Clara')\nprint(1)")
  expect(told.trees).toBe(1)
  await run("click('Boris')\nprint(has('Send'), has('Mute'))")
  expect(told.trees).toBe(2)
})

test('it stops at the first line that is not as it says, with why and what was done', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  const {
    report,
    missed,
    state: shown,
  } = await run("click('Boris')\nprint('here')\nclick('Sned')\nclick('Send')")
  expect(missed).toBe(true)
  expect(report).toBe(
    'Line 3: click(\'Sned\')\nno control is named "Sned"; read the page for its refs, or `find` it: a long list draws a row only near it\n\n1 done before it.\n\nhere',
  )
  expect(shown).toContain('- button "Send"')
  expect(state.sent).toEqual([])
})

test('one that is wrong as it is written does nothing', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  expect(await run("click('Boris')\nclcik('Send')")).toMatchObject({
    missed: true,
    state: null,
    report: 'Nothing was done.\nline 2: there is no `clcik` here: `click` is meant',
  })
  expect(state.acts).toEqual([])
})

test('a miss can be looked for and lived with', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  expect(
    (
      await run(
        "if (!find('Dora')) print('no Dora')\ntry { click('Dora') } catch { print('none to press') }\nwait('Dora', 1) || 'gave up'",
      )
    ).report,
  ).toBe('no Dora\nnone to press\ngave up')
  expect((await run("find('Dora')\nprint('on')")).report).toContain(
    'Line 1: find(\'Dora\')\n"Dora" is nowhere in the page',
  )
})

test('it waits until something is so', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  setTimeout(() => (state.open = 'Clara'), 20)
  expect((await run("wait(() => has('Send'), 5)\none('heading').name")).report).toBe('Clara')
  expect((await run("wait(() => one('nobody').click(), 0.01)")).report).toContain(
    'it was not so within 0.01 s',
  )
})

test('the person is asked before the act that says so, and by a question of its own', async () => {
  const { app, state } = chatApp()
  const questions: string[] = []
  const { run, told } = programsOver(
    { Chats: app },
    { asks: async (question) => (questions.push(question), question.startsWith('Send')) },
  )
  await run("click('Boris'); type('Hi'); press('Enter', { asks: 'Send “Hi” to Boris?' })")
  expect(told.asked.filter((one) => one !== null)).toEqual(['Send “Hi” to Boris?'])
  expect(state.sent).toEqual(['Boris: Hi'])
  expect((await run("[ask('Send all?'), ask('Delete all?')]")).report).toBe('true\nfalse')
  expect(questions).toEqual(['Send all?', 'Delete all?'])
  expect((await run("click('Boris', { ask: 'x' })")).report).toContain(
    'beside what `click` is of stands only',
  )
})

test('it goes from app to app, each by its own name as well', async () => {
  const [one, two] = [chatApp(), chatApp()]
  const { run } = programsOver({ Chats: one.app, Mail: two.app })
  const { report } = await run(
    "click('Anna')\nconst mail = open('Mail')\nclick('Clara')\nconst chats = open('Chats')\nmail.click('Boris')\nfill('Message', 'x')\nreturn [mail.name, chats.name, mail.one('heading').name, one('heading').name]",
  )
  expect(report).toBe('Mail\nChats\nBoris\nAnna')
  expect([one.state.field, two.state.field]).toEqual(['x', ''])
  expect((await run("open('Nothing')")).report).toContain('there is no app called Nothing')
})

test('what one program has named the next has too', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  await run("const rows = all('row')\nconst nameOf = (row) => row.name.split(' | ')[0]")
  expect((await run('rows.map(nameOf).join()')).report).toBe('Anna,Boris,Anna Smith,Clara')
})

test('a picture goes with the answer, and menus are looked through by words', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  expect(await run('shot()\nprint("seen")')).toMatchObject({
    report: 'seen',
    shot: { data: 'pic' },
  })
  expect((await run("menu('export')")).report).toBe('File › Export As…')
})

test('what it prints is cut where it is too much, with how to print less', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  const { report } = await run("print('x'.repeat(30000))")
  expect(report.length).toBeLessThan(24_200)
  expect(report).toEndWith('6000 more characters: print less, by `filter` and `slice`')
})

test('what there is to know beside that a thing was done is told with the answer, once', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  const { report } = await run("click('Pin'); click('Pin'); print('pinned')")
  expect(report).toBe('Notes has come in front by it.\n\npinned')
})

test('a command of a menu is chosen by its path, however that is written, and by its name alone only where it does no more than open something', async () => {
  const { app, state } = chatApp()
  const { run } = programsOver({ Chats: app })
  await run("click('File › New Chat'); click('File > New Chat'); click('File->Export As…')")
  expect(state.acts).toEqual([
    'click menu:File › New Chat',
    'click menu:File › New Chat',
    'click menu:File › Export As…',
  ])
  expect((await run("click('Export As')")).report).toContain(
    '“Export As” is the command File › Export As….',
  )
  expect(state.acts.at(-1)).toBe('click menu:File › Export As…')
  const done = state.acts.length
  const { report, missed } = await run(
    "for (const name of ['Find…', 'Undo']) { try { click(name) } catch (error) { print(error.message) } }",
  )
  expect(missed).toBe(false)
  expect(report).toContain('its menus have Edit › Find › Find…, View › Find…')
  expect(report).toContain('its menus have Edit › Undo')
  expect(state.acts).toHaveLength(done)
})

test('a name that a thing or an app does not have is said, with what it has', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  expect((await run("one('row').children")).report).toContain(
    '`one(…)` has no `children`: it has role, name, text, value, on, selected',
  )
  expect((await run("const chats = open('Chats'); chats.title")).report).toContain(
    '`chats` has no `title`',
  )
  expect(
    (await run("click('Clara'); fill('Mute', true); [one('Mute').checked, one('Mute').label]"))
      .report,
  ).toBe('true\nMute')
})

test('the very first program of a chat scrolls and looks in a part of the window as any later one', async () => {
  const { run } = programsOver({ Chats: chatApp().app })
  for (const line of [
    "scroll('down', 'Chats')",
    "scroll(all('row')[3])",
    "all('row')[3].show()",
    "find('Clara', 'Chats')",
  ]) {
    const { run: first } = programsOver({ Chats: chatApp().app })
    expect((await first(line)).missed, line).toBe(false)
  }
  expect((await run("all('textboxes').length + all('checkboxes').length")).report).toBe('1')
})
