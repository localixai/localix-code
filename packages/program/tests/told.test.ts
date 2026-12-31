/**
 * What whoever wrote a program is told: all that is wrong with it before anything is done, and where and why it ended early, in
 * words that say what to write instead; what it waits for, in its order; and what one program leaves to the next.
 */
import { expect, test } from 'bun:test'

import { Refused, Session, TOLD, toldOf, Unmet } from '../src/index.ts'

const ports = { now: () => performance.now(), date: Date.now, rest: () => Promise.resolve() }
const session = (given: Readonly<Record<string, unknown>> = {}) => new Session(given, ports)
const refused = async (source: string, given: Readonly<Record<string, unknown>> = {}) => {
  try {
    await session(given).run(source)
  } catch (error) {
    if (error instanceof Refused) return error.message
    throw error
  }
  return null
}
const why = async (source: string, given: Readonly<Record<string, unknown>> = {}) => {
  const { fault } = await session(given).run(source)
  return fault === null ? null : `${fault.line} ${fault.said} | ${fault.why}`
}

test('all that is wrong is told at once, before anything is done', async () => {
  let done = 0
  const click = () => void (done += 1)
  expect(await refused("click('a')\nclik('b')\nclass A {}\nsetTimout(1)", { click })).toBe(
    'line 2: there is no `clik` here: `click` is meant\nline 3: no classes here: a function or a plain object does\nline 4: there is no `setTimout` here',
  )
  expect(done).toBe(0)
})

test('what cannot be read is told by its line', async () => {
  expect(await refused("click('a')\nif (", { click: () => 1 })).toBe(
    'line 2: it cannot be read as JavaScript: Unexpected token',
  )
  expect(await refused('const x: string = 1')).toBe(
    'line 1: it cannot be read as JavaScript: Unexpected token',
  )
})

test('what goes wrong on the way is told by its line and the name it is by', async () => {
  expect(await why('const a = {}\n\na.b.c')).toBe('3 a.b.c | `a.b` is undefined: it has no `c`')
  expect(await why('const rows = [1]\nrows.fliter((x) => x)')).toBe(
    '2 rows.fliter((x) => x) | `rows`, which is a list, has no `fliter`: `filter` is meant',
  )
  expect(await why("const app = { click: 1 }\napp.clik('a')")).toBe(
    "2 app.clik('a') | `app` has no `clik`: `click` is meant",
  )
  expect(await why('const a = 1\na = 2')).toBe('2 a = 2 | `a` is a `const`: it is given once')
  expect(await why('let n = 1\nn()')).toBe('2 n() | `n` is no function')
  expect(await why('for (const x of 5) {}')).toBe(
    '1 for (const x of 5) {} | `what is gone through` is no list: it is number',
  )
  expect(await why('later\nlet later = 1')).toBe('1 later | `later` is used before it is given')
  expect(await why("const f = () => {\n  throw new Error('no such chat')\n}\nf()")).toBe(
    "2 throw new Error('no such chat') | no such chat",
  )
})

test('what takes time is waited for where it stands, with `await` and without, one after another', async () => {
  const log: string[] = []
  const given = {
    press: async (name: string) => {
      log.push(`${name} begins`)
      await Promise.resolve()
      log.push(`${name} is done`)
      return name.length
    },
  }
  const { value } = await session(given).run(
    "const n = press('one')\nif (press('three') > 4) log = 1\nvar log\nreturn [n, ['a', 'bb'].map((x) => press(x)), await press('cc')]",
  )
  expect(value).toEqual([3, [1, 2], 2])
  expect(log.filter((_, at) => at % 2 === 0)).toEqual([
    'one begins',
    'three begins',
    'a begins',
    'bb begins',
    'cc begins',
  ])
  expect(log.filter((_, at) => at % 2 === 1)).toEqual([
    'one is done',
    'three is done',
    'a is done',
    'bb is done',
    'cc is done',
  ])
})

const noB = (name: string) => (name === 'b' ? Promise.reject(new Error('no b')) : true)

test('of a whole program in one line the very part that failed is told', async () => {
  const given = { press: noB }
  const long = `const words = ${JSON.stringify('x'.repeat(200))}; press('a'); press('b'); press('c')`
  expect(await why(long, given)).toBe("1 press('b') | no b")
  expect(await why("press('a'); press('b')", given)).toBe("1 press('a'); press('b') | no b")
})

test('what a given function refuses is an error of that line, and can be caught', async () => {
  const given = {
    press: (name: string) => Promise.reject(new Error(`no control is named "${name}"`)),
  }
  expect(await why("const a = 1\npress('Anna')\n", given)).toBe(
    '2 press(\'Anna\') | no control is named "Anna"',
  )
  const { value } = await session(given).run("try { press('x') } catch (e) { return e.message }")
  expect(value).toBe('no control is named "x"')
  // One that is refused with words alone, as what is done outside the page is, is an error as well.
  const words = { press: () => Promise.reject('stale: it is gone') }
  const caught = 'try { press() } catch (e) { return [e.message, e instanceof Error] }'
  expect((await session(words).run(caught)).value).toEqual(['stale: it is gone', true])
  expect((await session().run("try { throw 'text' } catch (e) { return e }")).value).toBe('text')
})

test('a function of the program’s is one that what it is given can call', async () => {
  const given = {
    until: async (is: () => Promise<unknown>) => {
      let tries = 1
      while (!(await is())) tries += 1
      return tries
    },
    with: ({ each }: { each: (n: number) => Promise<unknown> }) => each(4),
  }
  const { value } = await session(given)
    .run(
      'let n = 0\nreturn [until(() => ++n > 3), n, with2({ each: (x) => x * 2 })]\n'.replace(
        'with2',
        'twice',
      ),
    )
    .catch(() => ({ value: null }))
  expect(value).toBeNull()
  const { value: came } = await session({ ...given, twice: given.with }).run(
    'let n = 0\nreturn [until(() => ++n > 3), n, twice({ each: (x) => x * 2 })]',
  )
  expect(came).toEqual([4, 4, 8])
})

test('a call that comes to nothing is a no for who reads it, and the end where nobody does', async () => {
  const given = {
    wait: async (text: string) => (text === 'here' ? true : new Unmet(`"${text}" did not appear`)),
  }
  expect((await session(given).run("if (!wait('Saved')) return 'not saved'")).value).toBe(
    'not saved',
  )
  expect(
    (await session(given).run("const is = wait('Saved')\nreturn [is, wait('here')]")).value,
  ).toEqual([false, true])
  expect(await why("wait('here')\nawait wait('Saved')\nthrow 1", given)).toBe(
    '2 await wait(\'Saved\') | "Saved" did not appear',
  )
  expect(await why("if (true) {\n  wait('Saved')\n}", given)).toBe(
    '2 wait(\'Saved\') | "Saved" did not appear',
  )
})

test('what one program has named the next still knows, and may name anew', async () => {
  const all = session()
  await all.run("const rows = ['a', 'b']\nfunction first(x) { return x[0] }\nlet n = 1")
  expect((await all.run('first(rows) + n')).value).toBe('a1')
  expect((await all.run('const rows = [9]\nn += 1\nreturn [first(rows), n]')).value).toEqual([9, 2])
  // What it had named before it went wrong stays.
  await all.run('const kept = 5\nnull.x')
  expect((await all.run('kept')).value).toBe(5)
})

test('its last line is what it comes to, unless it returns something', async () => {
  expect((await session().run('1 + 1')).value).toBe(2)
  expect((await session().run('const a = [1]\na')).value).toEqual([1])
  expect((await session().run('5\nif (true) { 6 }')).value).toBe(6)
  expect((await session().run('return 1\n2')).value).toBe(1)
  expect((await session().run('')).value).toBeUndefined()
})

test('an answer is told in as few signs as it takes', () => {
  expect(toldOf('as it is')).toBe('as it is')
  expect(toldOf(['a', 'b\nc'])).toBe('a\nb ⏎ c')
  expect(toldOf([{ name: 'a', n: 1 }, { name: 'b' }])).toBe('{"name":"a","n":1}\n{"name":"b"}')
  expect(toldOf({ a: new Map([['x', 1]]), b: new Set([1]) })).toBe('{"a":{"x":1},"b":[1]}')
  expect([toldOf([]), toldOf(null), toldOf(undefined), toldOf(5)]).toEqual([
    '[]',
    'null',
    'undefined',
    '5',
  ])
  const row = { name: 'Anna', press: () => 1, [TOLD]: 'row "Anna" [e2]' }
  expect(toldOf([row, { of: row }])).toBe('row "Anna" [e2]\n{"of":"row \\"Anna\\" [e2]"}')
  const round: { me?: unknown } = {}
  round.me = round
  expect(toldOf(round)).toBe('{"me":"…"}')
})

const value = async (source: string) => (await session().run(source)).value

test('its answer is what the last line came to, within an `if` or a `try` too, and none of a loop', async () => {
  expect(await value('1; 2')).toBe(2)
  expect(await value("if (1 > 2) 'a'; else { 'b'; 'c' }")).toBe('c')
  expect(await value("try { nothing.at } catch { 'none' }".replace('nothing', '(null)'))).toBe(
    'none',
  )
  expect(await value('const all = []; for (const n of [1, 2]) all.push(n)')).toBeUndefined()
  expect(await value('if (true) { for (const n of [1, 2]) n }')).toBeUndefined()
  expect(await value("const f = () => { 'inside' }; f()")).toBeUndefined()
  expect(await value('5; const a = 1')).toBeUndefined()
  expect(await value('5;;')).toBe(5)
})

const two = (count: number) => String(Math.trunc(Math.abs(count))).padStart(2, '0')

test('a moment is told by the person’s own clock, and is written into JSON as JSON has it', async () => {
  const at = new Date(2027, 0, 1, 0, 30)
  const ahead = -at.getTimezoneOffset()
  const here = `2027-01-01T00:30:00${ahead < 0 ? '-' : '+'}${two(ahead / 60)}:${two(ahead % 60)}`
  expect(toldOf(at)).toBe(here)
  expect(toldOf([at, { at }])).toBe(`${here}\n{"at":"${here}"}`)
  expect(toldOf(new Date(Number.NaN))).toBe('no day')
  const run = await session({ at }).run('JSON.stringify({ at })')
  expect(run.value).toBe(JSON.stringify({ at }))
})

test('a name is known where it is said, and nowhere else', async () => {
  let done = 0
  const click = () => void (done += 1)
  expect(await refused("[1].map((row) => row)\nclick('Save')\nrow", { click })).toBe(
    'line 3: there is no `row` here',
  )
  expect(await refused('for (const one of [1]) one\none')).toBe('line 2: there is no `one` here')
  expect(await refused('try { x } catch (error) { error }\nerror')).toContain(
    'line 2: there is no `error` here',
  )
  expect(done).toBe(0)
  const well = `
    later(); function later() { return inner }
    if (true) { var out = 1; const inner2 = 2; out + inner2 }
    const inner = out
    const f = function named(n) { return n === 0 ? 'end' : named(n - 1) }
    for (let i = 0; i < 1; i += 1) { const { a: [b = i] } = { a: [] }; f(b) }
    switch (1) { case 1: { let s = 2; s } }
    f(2)
  `
  expect((await session().run(well.replace('later(); ', ''))).fault).toBeNull()
})

test('a name is one and the same for the programs after, and a given one is what it was given as', async () => {
  const all = new Session({ click: () => 'clicked' }, ports)
  await all.run('let n = 0; const inc = () => (n += 1)')
  expect((await all.run('inc(); inc(); n')).value).toBe(2)
  expect((await all.run('n = 10; inc(); n')).value).toBe(11)
  expect((await all.run("const click = () => 'mine'; click()")).value).toBe('mine')
  expect((await all.run('click()')).value).toBe('clicked')
})

test('a language is told how it is to order and to write', async () => {
  const program = `
    const files = ['img10.jpg', 'img2.jpg']
    const how = { numeric: true, sensitivity: 'base' }
    return [
      files.sort((a, b) => a.localeCompare(b, undefined, how)).join(),
      files.sort((a, b) => a.localeCompare(b, ['en-US', 'el'], how)).join(),
      (0.5).toLocaleString('en', { style: 'percent' }),
      new Date(0).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long' }),
    ]
  `
  expect((await session().run(program)).value).toEqual([
    'img2.jpg,img10.jpg',
    'img2.jpg,img10.jpg',
    '50%',
    'January',
  ])
})
