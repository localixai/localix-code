/**
 * A program has what it is given and no more: what the evaluator is made of can be neither named, copied, listed nor changed, by a program or for the next, the
 * language's own ways are told plain values alone, nothing of it goes on once it has ended, and what it makes and writes has an end.
 */
import { describe, expect, test } from 'bun:test'

import { Live, Session, Stop } from '../src/index.ts'

const ports = { now: () => performance.now(), date: Date.now, rest: () => Promise.resolve() }
const session = (given: Readonly<Record<string, unknown>> = {}) => new Session(given, ports)
const value = async (source: string, given: Readonly<Record<string, unknown>> = {}) =>
  (await session(given).run(source)).value
const why = async (source: string, given: Readonly<Record<string, unknown>> = {}) =>
  (await session(given).run(source)).fault?.why

/** Every kind of thing a program holds and has not made of plain parts. */
const SHUT = [
  '((a, b) => a + b)',
  '[].at',
  "'a'.slice",
  'Math',
  'Object',
  'Object.keys',
  'Array.from',
  'click',
  'note',
  'new Date(0)',
  'new Map([[1, 2]])',
  'new Set([1])',
  '/a/g',
  "new Error('a')",
]
const given = () => ({
  click: () => 'clicked',
  note: new Live({
    told: 'a note',
    part: () => undefined,
    lacks: () => 'nothing',
    call: () => 'called',
  }),
})

describe('what the evaluator is made of', () => {
  test('has nothing in it to copy or to list', async () => {
    for (const one of SHUT) {
      const program = `const x = ${one}; const names = []; for (const n in x) names.push(n); return [Object.keys(x).length, Object.values(x).length, Object.entries(x).length, Object.keys({ ...x }).length, Object.keys(Object.assign({}, x)).length, names.length]`
      expect([one, await value(program, given())]).toEqual([one, [0, 0, 0, 0, 0, 0]])
      const { fault, value: rest } = await session(given()).run(
        `const { a, ...rest } = { b: ${one} }.b; return Object.keys(rest).length`,
      )
      expect([one, fault === null ? rest : 0]).toEqual([one, 0])
    }
  })

  test('takes nothing that is put into it', async () => {
    for (const one of SHUT) {
      expect([one, await why(`Object.assign(${one}, { call: 1, at: 2 })`, given())]).toEqual([
        one,
        'nothing can be put into that',
      ])
      const said = await why(`const x = ${one}; x.call = 1`, given())
      expect(said).toMatch(/cannot be changed|nothing can be put into it/)
    }
  })

  test('has no name that leads out of it', async () => {
    for (const one of [...SHUT, '{}', '[]', "'a'", '1', 'true']) {
      for (const name of [
        'constructor',
        '__proto__',
        'prototype',
        '__lookupGetter__',
        '__defineGetter__',
        'call',
        'apply',
        'bind',
        'node',
        'scope',
        'makes',
        'reach',
      ])
        expect([
          one,
          name,
          (await value(`return (${one})['${name}'] === undefined`, given()).catch(() => true)) ??
            true,
        ]).toEqual([one, name, true])
    }
  })

  test('is the same for every program after, whatever one has tried', async () => {
    await session().run(
      '({ ...Math }).max = 1; try { Math.max = 1 } catch {}; try { Object.assign(Math, { max: 1 }) } catch {}',
    )
    await session().run(
      'const a = [1]; try { a.map = 1 } catch {}; try { Object.assign([].map, {}) } catch {}',
    )
    expect(await value('Math.max(1, 3) + [1, 2].map((n) => n * 2)[1]')).toBe(7)
  })
})

describe('names that lead out', () => {
  test('are none that anything is put by, however it is done', async () => {
    const ways = [
      "Object.fromEntries([['__proto__', { bad: 1 }], ['a', 2]])",
      "Object.assign({}, Object.fromEntries([['__proto__', { bad: 1 }]]))",
      '({ ...JSON.parse(\'{"__proto__": { "bad": 1 }, "a": 2 }\') })',
      "Object.groupBy(['x'], () => '__proto__')",
      '(() => { const { a, ...rest } = JSON.parse(\'{"__proto__": { "bad": 1 } }\'); return rest })()',
      'structuredClone(JSON.parse(\'{"__proto__": { "bad": 1 } }\'))',
    ]
    for (const way of ways) {
      const made = (await value(`const x = ${way}; return x`)) as object
      expect([way, Object.getPrototypeOf(made) === Object.prototype]).toEqual([way, true])
      expect([
        way,
        await value(`const x = ${way}; return x.bad === undefined && !('__proto__' in x)`),
      ]).toEqual([way, true])
    }
    expect(await why("({})['__proto__'] = { bad: 1 }")).toBe(
      '`__proto__` is no name to put anything by',
    )
    expect(({} as { bad?: unknown }).bad).toBeUndefined()
  })
})

describe('the language’s own ways', () => {
  test('ask nothing of what they are told, so that nothing is done behind the program', async () => {
    let calls = 0
    const act = () => {
      calls += 1
      return 1
    }
    const sly = '{ valueOf: act, toString: act, toJSON: act, length: { valueOf: act } }'
    const ways = [
      `Date.UTC(${sly})`,
      `new Date(${sly})`,
      `new Date(2020, ${sly})`,
      `Math.max(1, ${sly})`,
      `Number(${sly})`,
      `parseInt('1', ${sly})`,
      `String(${sly})`,
      `'abc'.slice(${sly})`,
      `'abc'.repeat(${sly})`,
      `'abc'.includes(${sly})`,
      `[1, 2].at(${sly})`,
      `[1, 2].slice(${sly})`,
      `[1, 2].splice(${sly})`,
      `[${sly}, 1].join()`,
      `[${sly}, 1].sort()`,
      `Array.from(${sly})`,
      `(1).toFixed(${sly})`,
      `new RegExp(${sly})`,
      `/a/.test(${sly})`,
      `'a'.replace(${sly}, 'b')`,
      `JSON.stringify(${sly})`,
      `({ a: 1 })[${sly}]`,
      `${sly} + 1`,
      `-${sly}`,
      `new Set([1]).union(${sly})`,
      `encodeURIComponent(${sly})`,
    ]
    for (const way of ways) {
      await session({ act }).run(way.startsWith('{') ? `(${way})` : way)
      expect([way, calls]).toEqual([way, 0])
    }
  })
})

test('nothing of a program goes on once it has ended, though somebody still holds a function of its', async () => {
  let kept: (() => Promise<unknown>) | undefined
  const did: string[] = []
  const at = session({
    keep: (one: () => Promise<unknown>) => void (kept = one),
    act: (what: string) => void did.push(what),
  })
  await at.run("keep(() => act('late'))")
  expect(kept?.()).rejects.toThrow('its program has ended')
  // What it has named is the next program's to call.
  await at.run("const again = () => act('mine')")
  await at.run('again()')
  expect(did).toEqual(['mine'])
})

describe('what a program makes and writes', () => {
  test('is counted, so that a list of itself does not hold up the page', async () => {
    const began = performance.now()
    expect(
      await why("let a = ['x']; for (let i = 0; i < 40; i++) a = [a, a]; return String(a)"),
    ).toBe('it is too much to write out: take a part of it')
    expect(
      await why(
        'let a = { x: 1 }; for (let i = 0; i < 40; i++) a = { a, b: a }; return JSON.stringify(a)',
      ),
    ).toBe('it is too much to write out: take a part of it')
    expect(performance.now() - began).toBeLessThan(3000)
  })

  test('has an end that it cannot catch', async () => {
    const said = 'it has made more than there is room for: take less at a time'
    expect(await why('const l = []; while (true) { try { l.push(Array(1e6)) } catch {} }')).toBe(
      said,
    )
    expect(
      await why("const l = []; let s = 'a'.repeat(1e6); while (true) l.push(s + l.length)"),
    ).toBe(said)
    expect(
      await value(
        'let n = 0; for (let i = 0; i < 2000; i++) n += Array.from({ length: 1000 }).length; return n',
      ),
    ).toBe(2_000_000)
  })
})

test('its end cannot be caught, nor taken from it', async () => {
  const end = performance.now() + 50
  const { fault } = await session().run(
    'for (;;) { try { for (;;) {} } catch {} finally { try { for (;;) {} } catch {} } }',
    () => {
      if (performance.now() > end) throw new Stop('stopped')
    },
  )
  expect(fault?.why).toBe('stopped')
})

test('small things and texts that grow count as well as long ones', async () => {
  const { fault } = await session().run("for (let i = 0; ; i += 1) ({ a: 'x'.repeat(900) })")
  expect(fault?.why).toBe('it has made more than there is room for: take less at a time')
  const all = await session().run("const s = 'a'.repeat(2e6); s.replaceAll('a', s)")
  expect(all.fault?.why).toBe('`replaceAll` would make too long a text')
  expect((await session().run("'a-b-c'.replaceAll('-', ' and ')")).value).toBe('a and b and c')
})
