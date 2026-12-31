/**
 * The functions a program has: each does in the app it works in what a person does, waits for that where it stands, and ends the
 * program with why where it cannot be done. What only looks answers with what it saw.
 */
import { TOLD, Unmet } from '@localix-code/program'

import type { Acting, Target } from '../acting.ts'
import { asksOf } from '../asks.ts'
import type { ControlAct } from '../controls.ts'
import { scrolled, sought, waitFor } from '../interact.ts'
import type { Call } from '../interact.ts'
import { press } from '../keyboard.ts'
import type { PagePort } from '../page.ts'
import { outlineText } from '../reading.ts'
import type { Does } from './things.ts'
import { isWanted, likeliest, placeOf, thingsOf } from './things.ts'
import { folded } from './window.ts'
import type { Place, Watch } from './work.ts'
import { SAID, Work } from './work.ts'

/** So long at most a program waits for one thing, in seconds; and where it does not say. */
const MOST_WAIT = 120
const WAIT = 10
/** A wait for a text is asked of the page in parts of no more than this. */
const PART_MS = 10_000
const MOST_TEXT = 200_000
const KEY_DELAY = 40

type Named = Readonly<Record<string, unknown>>

const isThing = (value: unknown): value is Named =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const wordsOf = (what: unknown, name: string): string => {
  if (typeof what === 'string' && what.trim() !== '') return what
  throw new Error(`\`${name}\` is told words`)
}

const writtenOf = (value: unknown, name: string): string => {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  throw new Error(
    `\`${name}\` is told a text, a number, or true or false, not ${value === null ? 'null' : typeof value}`,
  )
}

const secondsOf = (seconds: unknown): number =>
  Math.min(MOST_WAIT, Math.max(0, Number(seconds) || 0)) * 1000

/** What is done with a thing, or with what a program names. */
function doesOf(work: Work): Does {
  const act = (op: ControlAct['op']) => (at: unknown, how?: unknown) =>
    work.act(op, at, asksOf(how, SAID[op]))
  return {
    click: act('click'),
    double: act('double'),
    right: act('context'),
    hover: act('hover'),
    fill: (at, value, how) =>
      work.act('type', at, asksOf(how, 'fill'), { value: writtenOf(value, 'fill') }),
    select: (at, option, how) =>
      work.act('select', at, asksOf(how, 'select'), { value: writtenOf(option, 'select') }),
    drag: (at, to, how) => work.act('drag', at, asksOf(how, 'drag'), { to }),
    show: (at) =>
      work.doing('scroll to it', null, async (acting) => {
        const thing = await work.meant(at, 'hover')
        await scrolled(callOf(acting, thing), thing.ref)
      }),
  }
}

/** What a scroll and a look for a text are carried out by. `at`: what was found for it just now, whose ref is of that look and of none before, which a program may not have had. */
const callOf = ({ page, known }: Acting, at?: Target, input: Call['input'] = {}): Call => ({
  page,
  known: at === undefined ? known : { ...known, issued: at.epoch },
  input,
  report: [],
})

/** The same in one part of the window, or in all of it. */
async function callIn(work: Work, acting: Acting, part: unknown): Promise<Call> {
  if (part === undefined) return callOf(acting)
  const pane = await work.meant(part, 'in')
  return callOf(acting, pane, { within: pane.ref })
}

/** Waits for words, for what a function says, or for so many seconds. */
async function waited(work: Work, what: unknown, seconds: unknown): Promise<unknown> {
  const { watch } = work
  const ms = secondsOf(seconds)
  watch.goesOn()
  watch.does(typeof what === 'string' ? `wait for “${what}”` : 'wait')
  if (typeof what === 'number') {
    await watch.rest(secondsOf(what))
    return undefined
  }
  if (typeof what === 'function')
    return (
      (await work.until(what as () => unknown, ms)) ||
      new Unmet(`it was not so within ${ms / 1000} s`)
    )
  if (what instanceof RegExp || isWanted(what))
    return (
      (await work.until(() => isThere(work, what), ms)) ||
      new Unmet(`it did not appear within ${ms / 1000} s`)
    )
  const text = wordsOf(what, 'wait')
  for (let left = ms; left > 0; left -= PART_MS) {
    watch.goesOn()
    work.forget()
    if ((await waitFor(work.page, text, Math.min(left, PART_MS))).shown) return true
  }
  return new Unmet(`"${text}" did not appear within ${ms / 1000} s`)
}

const isThere = async (work: Work, what: unknown): Promise<boolean> =>
  (await work.parts(what, 'any')).found.length > 0

/** What only looks. */
const looksOf = (work: Work) => ({
  look: async (part?: unknown) => {
    work.watch.goesOn()
    const within = part === undefined ? undefined : await work.within(part)
    await work.watch.lands(work.page)
    const seen = await work.page.snapshot(within === undefined ? undefined : { within })
    // All a program prints is marked as the page's, once: its heading is not.
    const whole = outlineText(seen)
    const [, where = '', ...lines] = folded(whole).split('\n')
    if (within !== undefined) return lines.join('\n')
    const shown = [where, ...lines].join('\n')
    work.place.looked(whole, shown, seen.epoch)
    return shown
  },
  all: async (what?: unknown) => thingsOf(await work.parts(what, 'all'), doesOf(work)),
  one: async (what?: unknown) => likeliest(await work.parts(what, 'any'), what, doesOf(work)),
  has: (what: unknown) => isThere(work, what),
  text: async () => {
    work.watch.goesOn()
    await work.watch.lands(work.page)
    return (await work.page.read(0, MOST_TEXT)).text
  },
  menu: async (words: unknown = '') => {
    const parts = String(words).toLowerCase().split(/\s+/).filter(Boolean)
    const paths = (await work.page.commands?.()) ?? []
    return paths.filter((path) => parts.every((word) => path.toLowerCase().includes(word)))
  },
  shot: async () => {
    work.watch.goesOn()
    await work.place.shoot()
    return true
  },
})

/** What came of text or keys beside, once they are there. */
const andSaid = async (work: Work, page: PagePort, done: Promise<unknown>): Promise<void> => {
  await done
  const came = page.came?.() ?? null
  if (came !== null) work.watch.adds(came)
}

/** What goes where the keys go, and what moves the window. */
const movesOf = (work: Work) => ({
  type: (text: unknown, how?: unknown) =>
    work.doing('type', asksOf(how, 'type'), ({ page }) =>
      andSaid(work, page, page.type(writtenOf(text, 'type'))),
    ),
  press: (...given: readonly unknown[]) => {
    const how = isThing(given.at(-1)) ? given.at(-1) : undefined
    const keys = (how === undefined ? given : given.slice(0, -1)).flat()
    if (keys.length === 0 || !keys.every((key) => typeof key === 'string'))
      throw new Error("`press` is told keys: press('Cmd+S'), press('Down', 'Enter')")
    return work.doing(`press ${keys.join(', ')}`, asksOf(how, 'press'), ({ page }) =>
      andSaid(work, page, press(page, keys, KEY_DELAY)),
    )
  },
  scroll: (to: unknown, part?: unknown) =>
    work.doing('scroll', null, async (acting) => {
      const thing = placeOf(to)
      const said =
        thing === null
          ? await scrolled(await callIn(work, acting, part), wordsOf(to, 'scroll'))
          : await scrolled(callOf(acting, thing), thing.ref)
      return !said.startsWith('Nothing moved')
    }),
  find: (text: unknown, part?: unknown) =>
    work.doing(`find “${String(text)}”`, null, async (acting) => {
      const { said, missed } = await sought(await callIn(work, acting, part), wordsOf(text, 'find'))
      return missed ? new Unmet(said) : true
    }),
  wait: (what: unknown, seconds: unknown = WAIT) => waited(work, what, seconds),
})

/** The functions for one app: `click`, `all` and the rest. */
export function namesOf(place: Place, watch: Watch): Readonly<Record<string, unknown>> {
  const work = new Work(place, watch)
  const { show: _show, ...acts } = doesOf(work)
  return { ...acts, ...movesOf(work), ...looksOf(work) }
}

/** An app as a program holds one: its name, and its functions. */
export const handleOf = (place: Place, watch: Watch): object => {
  const names = namesOf(place, watch)
  return Object.freeze({
    ...names,
    get name() {
      return place.name()
    },
    get [TOLD]() {
      return `the app ${place.name()}`
    },
  })
}
