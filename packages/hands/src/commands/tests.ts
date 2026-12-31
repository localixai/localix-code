/**
 * What `whose` picks by, told to the app, which goes through its things itself: `{ completed: false }`, `{ name: { _contains: 'trip' } }`, several at once,
 * and `_and`, `_or`, `_not` of such.
 */
import type { App } from './app.ts'
import { mayBeRead } from './gate.ts'
import type { Kind } from './terms.ts'
import { wireOf } from './told.ts'
import { BY } from './wire.ts'
import type { Wire } from './wire.ts'

/** The app's signs for how two values are compared, by the words of a program; each may have a `_` before it, as the system's own scripts write them. */
const SIGNS: Readonly<Record<string, string>> = {
  equals: '=   ',
  '=': '=   ',
  contains: 'cont',
  includes: 'cont',
  beginsWith: 'bgwt',
  startsWith: 'bgwt',
  endsWith: 'ends',
  greaterThan: '>   ',
  '>': '>   ',
  greaterThanEquals: '>=  ',
  '>=': '>=  ',
  lessThan: '<   ',
  '<': '<   ',
  lessThanEquals: '<=  ',
  '<=': '<=  ',
}
const JOINS: Readonly<Record<string, string>> = { _and: 'AND ', _or: 'OR  ' }
const NOT = new Set(['not', '!=', 'notEquals'])
const bare = (sign: string): string => sign.replace(/^_/, '')

/** Words an app can look for in place of a pattern that says no more than them: where they stand, and which they are. */
const WORDS = /^(\^?)([\p{L}\p{N} ,'-]+)(\$?)$/u
function wordsIn({ source }: RegExp): Readonly<Record<string, string>> | null {
  const [, begins = '', words, ends = ''] = WORDS.exec(source) ?? []
  if (words === undefined) return null
  if (begins !== '' && ends !== '') return { equals: words }
  return { [begins === '' ? (ends === '' ? 'contains' : 'endsWith') : 'beginsWith']: words }
}

type Named = Readonly<Record<string, unknown>>
const isNamed = (value: unknown): value is Named =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype

const joined = (how: string, tests: readonly Wire[]): Wire => {
  const [one] = tests
  if (one === undefined) throw new Error('`whose` is told what to pick by: { name: "Trip" }')
  return tests.length === 1 && how !== 'NOT ' ? one : { how, tests }
}

export function testOf(app: App, kind: Kind | null, test: unknown): Wire {
  if (!isNamed(test)) throw new Error('`whose` is told what to pick by: { name: "Trip" }')
  return joined(
    'AND ',
    Object.entries(test).map(([name, value]) => {
      const how = JOINS[name]
      if (how !== undefined)
        return joined(
          how,
          (Array.isArray(value) ? value : [value]).map((one) => testOf(app, kind, one)),
        )
      if (name === '_not')
        return joined(
          'NOT ',
          (Array.isArray(value) ? value : [value]).map((one) => testOf(app, kind, one)),
        )
      return fieldTest(app, kind, name, value)
    }),
  )
}

/** One field held against one value, or against several by their signs. */
function fieldTest(app: App, kind: Kind | null, name: string, value: unknown): Wire {
  const field = app.terms.field(kind, name)
  if (field === null) throw new Error(app.terms.lacks(kind, name))
  mayBeRead(field)
  const left: Wire = {
    want: BY.property,
    form: BY.property,
    key: { type: field.code },
    from: { it: true },
  }
  const against = (sign: string, one: unknown): Wire => ({
    test: sign,
    of: [left, wireOf(app, one, field)],
  })
  if (value instanceof RegExp) {
    const words = wordsIn(value)
    if (words !== null) return fieldTest(app, kind, name, words)
    throw new Error(
      `an app picks by words, not by ${String(value)}: .filter((one) => ${String(value)}.test(one.${field.name}()))`,
    )
  }
  if (!isNamed(value)) return against('=   ', value)
  return joined(
    'AND ',
    Object.entries(value).map(([sign, one]) => {
      if (NOT.has(bare(sign)))
        return joined('NOT ', [
          isNamed(one) ? fieldTest(app, kind, name, one) : against('=   ', one),
        ])
      const code = Object.hasOwn(SIGNS, bare(sign)) ? SIGNS[bare(sign)] : undefined
      if (code === undefined)
        throw new Error(
          `there is no \`${sign}\` to pick by: ${Object.keys(SIGNS)
            .filter((word) => /^\w/.test(word))
            .join(', ')}, not`,
        )
      return against(code, one)
    }),
  )
}
