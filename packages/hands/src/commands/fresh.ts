/**
 * Something new of an app's, `mail.Message({ subject: 'Hi' })`: it is nowhere until it is put into a list or made, and from then on it is what the app has made of it, so that a
 * program goes on with what it holds.
 */
import { Live } from '@localix-code/program'

import type { App, Thing } from './app.ts'
import { known, thingOf } from './app.ts'
import { asksOf } from '../asks.ts'
import type { Kind } from './terms.ts'
import { run, verbOf } from './verbs.ts'
import type { Spec } from './wire.ts'

/** One that the app has answered with. */
type Answered = (app: App, spec: Spec) => Live

interface New {
  readonly app: App
  readonly kind: Kind
  readonly fields: unknown
  readonly answered: Answered
  /** What it has become, once it is somewhere; null, it is nowhere yet. */
  is: Live | null
}
const news = new WeakMap<Live, New>()

export function made({ app }: Thing, kind: Kind, fields: unknown, answered: Answered): Live {
  const fresh: New = { app, kind, fields, answered, is: null }
  /** What it is reached by since it is somewhere. */
  const there = () => (fresh.is === null ? null : Live.reachOf(fresh.is))
  const lacks = (name: string) => `a new ${kind.said} is nowhere yet, and has no \`${name}\``
  const live: Live = new Live({
    get told() {
      return there()?.told ?? `a new ${kind.said}`
    },
    lacks: (name) => there()?.lacks(name) ?? lacks(name),
    part: (name, isValue) => {
      const is = there()
      if (is !== null) return is.part(name, isValue)
      return name === 'make' ? (how?: unknown) => make(fresh, live, asksOf(how, 'make')) : undefined
    },
    put: (name, value) => {
      const is = there()
      if (is === null) throw new TypeError(lacks(name))
      return is.put?.(name, value)
    },
  })
  news.set(live, fresh)
  return live
}

async function make(fresh: New, live: Live, asks: string | null, at?: Live): Promise<unknown> {
  const { kind, fields, answered } = fresh
  const app = fresh.app.now()
  const verb = verbOf(app, 'make')
  if (verb === null) throw new Error(`${app.name} makes nothing`)
  const given = {
    new: kind.said,
    ...(at === undefined ? {} : { at }),
    ...(fields === undefined ? {} : { withProperties: fields }),
    ...(asks === null ? {} : { asks }),
  }
  const is = await run({ app, verb, of: null, args: [given] }, answered)
  const thing = is instanceof Live ? thingOf(is) : undefined
  if (is instanceof Live && thing !== undefined) {
    fresh.is = is
    known(live, thing)
  }
  return is
}

/** Makes it where `all` of its kind stand. */
export function add(all: Live, added: unknown, asks: string | null): Promise<unknown> {
  const fresh = added instanceof Live ? news.get(added) : undefined
  if (fresh !== undefined) return make(fresh, added as Live, asks, all)
  const of = thingOf(all)
  throw new Error(
    `only something new is added so: ${of?.said ?? 'the list'}.push(app.${of?.kind?.said ?? 'Kind'}({ … }))`,
  )
}
