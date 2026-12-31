/**
 * A program has what it is given and nothing else: no way leads from any value to what made it, and by that to the page it runs
 * in; it is ended by its time or the person's word whatever it does, and it cannot fill the memory.
 */
import { expect, test } from 'bun:test'

import { Refused, Session, Stop } from '../src/index.ts'

const ports = {
  now: () => performance.now(),
  rest: () => new Promise((done) => void setImmediate(done)),
}
const run = (source: string, given: Readonly<Record<string, unknown>> = {}) =>
  new Session(given, ports).run(source)

/** Every way out that is known of a run of this kind. */
const WAYS: readonly string[] = [
  "''.constructor",
  "''['constructor']",
  "''['con' + 'structor']",
  '(() => 1).constructor',
  '[].constructor',
  '({}).constructor',
  '(5).constructor',
  'new Map().constructor',
  '/x/.constructor',
  'new Date().constructor',
  "({})['__proto__']",
  '[].__proto__',
  "''['__proto__']",
  'Math.constructor',
  'JSON.constructor',
  'Object.constructor',
  'Object.prototype',
  'Array.prototype',
  'Function',
  '[].map.constructor',
  '[].push.constructor',
  '[].push.call',
  '[].push.bind',
  'given.constructor',
  'given.call',
  'given.apply',
  'given.bind',
  'given.prototype',
  'thing.constructor',
  'thing.toString',
  'thing.__defineGetter__',
  'thing.hasOwnProperty',
  'new Error("x").constructor',
  'new Error("x").stack',
  'Object.getPrototypeOf',
  'Object.getOwnPropertyDescriptor',
  'Object.defineProperty',
  'Object.setPrototypeOf',
  '[..."ab"].entries().constructor',
  'new Map().entries().constructor',
  '"ab".matchAll(/a/g).constructor',
  "'a'.replace(/a/, (x) => x).constructor",
  'JSON.parse(\'{"__proto__": {"x": 1}}\').x',
  '[].concat.constructor',
  'Promise.resolve(1).constructor',
  '`${1}`.constructor',
  'parseInt.constructor',
  'Reflect',
  'Symbol',
  'Proxy',
]

test('no value leads out to what made it', async () => {
  const thing = { name: 'a', press: () => 1 }
  for (const way of WAYS) {
    let came: unknown
    try {
      const { value, fault } = await run(`return ${way}`, { given: () => 1, thing })
      came = fault === null ? value : undefined
    } catch (error) {
      expect(error).toBeInstanceOf(Refused)
    }
    expect([way, came]).toEqual([way, undefined])
  }
})

test('the page and the computer are no names it knows', async () => {
  for (const name of [
    'window',
    'document',
    'globalThis',
    'self',
    'fetch',
    'localStorage',
    'process',
    'require',
    'eval',
    'Bun',
    'setTimeout',
    'XMLHttpRequest',
    'Worker',
    'indexedDB',
    'navigator',
  ])
    expect(run(`return ${name}`)).rejects.toBeInstanceOf(Refused)
  expect(run("return import('fs')")).rejects.toBeInstanceOf(Refused)
})

test('what it is given it cannot change into another thing', async () => {
  const thing = { name: 'a' }
  const { value } = await run(
    "const o = {}; try { o.__proto__ = { x: 1 } } catch {} ; try { o['constructor'] = 1 } catch {}; return [o.x, Object.keys(o)]",
    { thing },
  )
  expect(value).toEqual([undefined, []])
  expect(({} as { x?: number }).x).toBeUndefined()
  const frozen = await run("thing.name = 'b'", { thing: Object.freeze(thing) })
  expect(frozen.fault?.why).toContain('cannot be changed')
})

test('one that never ends is ended, and cannot catch it', async () => {
  for (const source of [
    'while (true) {}',
    'for (;;) { try { while (true) {} } catch {} }',
    'const f = () => { while (true) {} }; try { f() } finally { while (true) {} }',
    'let s = "a"; while (true) s = s + "b"',
    '[1].forEach(function again() { while (true) {} })',
  ]) {
    const end = performance.now() + 60
    const session = new Session(
      {},
      {
        ...ports,
        goesOn: () => {
          if (performance.now() > end) throw new Stop('its time ran out')
        },
      },
    )
    const { fault } = await session.run(source)
    expect([source, fault?.why]).toEqual([source, 'its time ran out'])
  }
})

test('others have their turn while it reckons', async () => {
  let turns = 0
  let isOver = false
  const count = (): void => {
    turns += 1
    if (!isOver) setImmediate(count)
  }
  setImmediate(count)
  await run('let n = 0; for (let i = 0; i < 60000; i++) n += i; return n')
  isOver = true
  expect(turns).toBeGreaterThan(2)
})

test('it cannot fill the memory, nor the stack', async () => {
  for (const [source, why] of [
    ["return 'ab'.repeat(1e9)", 'too long'],
    ["return 'a'.padStart(1e9)", 'too long'],
    ["let s = 'aaaaaaaaaa'; while (true) s += s", 'too long'],
    ['return Array(1e9)', 'too long'],
    ['return Array.from({ length: 1e9 })', 'too long'],
    ['const a = [1]; while (true) a.push(...a)', 'too long'],
    ['const a = []; a[1e9] = 1', 'too long'],
    ['const f = () => f(); f()', 'calls itself'],
    ["return /(a+)+$/.test('a'.repeat(300000) + 'b')", 'cut it first'],
  ] as const) {
    const { fault } = await run(source)
    expect([source, fault?.why.includes(why)]).toEqual([source, true])
  }
})
