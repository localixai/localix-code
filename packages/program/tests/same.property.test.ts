/**
 * Whatever is reckoned with the language's signs and methods comes to what it does in the language itself: programs made at
 * random, run both ways. Where the language throws, so does this.
 */
import { test } from 'bun:test'
import { assert, asyncProperty, constantFrom, integer, letrec, oneof, tuple } from 'fast-check'

import { Session } from '../src/index.ts'

const ports = { now: () => performance.now(), date: Date.now, rest: () => Promise.resolve() }
const itself = (source: string): (() => Promise<unknown>) => {
  const Async = Object.getPrototypeOf(async () => undefined).constructor as FunctionConstructor
  return Async(source) as () => Promise<unknown>
}

const leaf = oneof(
  integer({ min: -9, max: 99 }).map(String),
  constantFrom(
    "'a'",
    "'bc'",
    "''",
    "' d '",
    '1.5',
    'true',
    'false',
    'null',
    'undefined',
    'n',
    's',
    'all',
    "'7'",
  ),
)
const PAIRS = [
  '+',
  '-',
  '*',
  '/',
  '%',
  '<',
  '>',
  '<=',
  '>=',
  '==',
  '!=',
  '===',
  '!==',
  '&&',
  '||',
  '??',
  '&',
  '|',
  '^',
  '<<',
  '>>',
  '>>>',
  ',',
]
const { whole } = letrec<{ whole: string }>((tie) => ({
  whole: oneof(
    { maxDepth: 5, withCrossShrink: true },
    leaf,
    tuple(tie('whole'), constantFrom(...PAIRS), tie('whole')).map(
      ([a, sign, b]) => `((${a}) ${sign} (${b}))`,
    ),
    tuple(constantFrom('-', '+', '!', '~', 'typeof ', 'void '), tie('whole')).map(
      ([sign, a]) => `(${sign}(${a}))`,
    ),
    tuple(tie('whole'), tie('whole'), tie('whole')).map(
      ([a, b, c]) => `((${a}) ? (${b}) : (${c}))`,
    ),
    tuple(tie('whole'), tie('whole')).map(([a, b]) => `[${a}, ...[${b}]]`),
    tuple(tie('whole'), tie('whole')).map(([a, b]) => `[${a}, ${b}].map((x, at) => [x, at])`),
    tuple(tie('whole'), tie('whole')).map(([a, b]) => `all.filter((x) => x === (${a}) || (${b}))`),
    tuple(tie('whole')).map(([a]) => `\`<\${s}\${n}\${typeof (${a})}>\``),
    tuple(tie('whole')).map(([a]) => `String(${a}).toUpperCase().split('A')`),
    tuple(tie('whole')).map(([a]) => `(n += Number(Boolean(${a})))`),
    tuple(tie('whole'), tie('whole')).map(([a, b]) => `({ p: ${a}, ['q' + n]: ${b} })?.p`),
    tuple(tie('whole'), tie('whole')).map(([a, b]) => `((x, y = ${a}) => [x, y])(${b})`),
    tuple(tie('whole')).map(([a]) => `all.reduce((sum, x) => sum + x, ${a})`),
  ),
}))

const START = "let n = 3; let s = 'st'; const all = [2, 'x', null];"

test('any sum of signs, texts and lists comes to the same', async () => {
  await assert(
    asyncProperty(whole, async (made) => {
      const source = `${START} return [${made}, n]`
      const real = await itself(source)().then(
        (value) => ({ value }),
        () => null,
      )
      const { value, fault } = await new Session({}, ports).run(source)
      if (real === null) return fault !== null
      return fault === null && Bun.deepEquals(value, real.value, true)
    }),
    { numRuns: 3000 },
  )
}, 30_000)
