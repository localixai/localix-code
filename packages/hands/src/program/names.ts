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
import { pathIn } from './menus.ts'
import { isWanted, likeliest, placeOf, thingsOf } from './things.ts'
import { saidOf } from './sought.ts'
import { pressedAt, textOf } from './tree.ts'
import { folded } from './window.ts'
import { filledIn } from './form.ts'
import { radioIn } from './radios.ts'
import type { Place, Watch } from './watch.ts'
import { isRef, Kept, SAID, Work } from './work.ts'

/** So long at most a program waits for one thing, in seconds; and where it does not say. */
const MOST_WAIT = 120
const WAIT = 10
/** A wait for a text is asked of the page in parts of no more than this. */
const PART_MS = 10_000
const MOST_TEXT = 200_000
const KEY_DELAY = 40

const isThing = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof RegExp)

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

/** What a control is called, and no ref. */
const isName = (at: unknown): at is string =>
  typeof at === 'string' && at.trim() !== '' && !isRef(at)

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
    fill: (at, value, how) => {
      // A form by its fields' words, each with what is to stand there.
      if (isThing(at) && placeOf(at) === null && (value === undefined || isThing(value))) {
        const all = Object.entries(at).map(
          ([words, one]) => [words, writtenOf(one, 'fill')] as const,
        )
        return filledIn(work, all, asksOf(value, 'fill'))
      }
      const [given, asks] = [writtenOf(value, 'fill'), asksOf(how, 'fill')]
      return isName(at)
        ? filledIn(work, [[at, given]], asks)
        : work.act('type', at, asks, { value: given })
    },
    select: async (at, option, how) => {
      const [value, asks] = [writtenOf(option, 'select'), asksOf(how, 'select')]
      const isRadio = isName(at) && radioIn((await work.tree()).parts, at, value) !== null
      return isRadio ? filledIn(work, [[at, value]], asks) : work.act('select', at, asks, { value })
    },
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

/** A thing by a pattern or by what it is, brought into sight: of all that its window has, or a part of it. */
async function broughtIn(
  work: Work,
  acting: Acting,
  what: RegExp | object,
  part: unknown,
): Promise<true | Unmet> {
  const named = what instanceof RegExp ? { name: what } : what
  const wanted = part === undefined ? what : { ...named, in: part }
  const isHere = await work.until(() => isThere(work, wanted), work.watch.soon())
  const { epoch, found } = await work.parts(wanted, 'all')
  const [first] = found
  if (!isHere && first === undefined) return new Unmet(`there is no ${saidOf(what)}`)
  // Words that are only read stand where what they are in does.
  const ref = first === undefined ? null : (pressedAt(first)?.ref ?? null)
  if (ref !== null) await scrolled(callOf(acting, { ref, epoch }), ref)
  return true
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

/** Whether there is one: in the window, or, by its path, in the menus. */
async function isThere(work: Work, what: unknown): Promise<boolean> {
  const path = typeof what === 'string' ? pathIn(what) : null
  const command = path === null ? null : await work.byPath(path)
  if (command !== null && 'ref' in command) return true
  return (await work.parts(what, 'any')).found.length > 0
}

/** What only looks. */
const looksOf = (work: Work, does: Does) => ({
  look: async (part?: unknown) => {
    work.watch.goesOn()
    const within = part === undefined ? undefined : await work.within(part)
    await work.watch.lands(work.page)
    const seen = await work.page.snapshot(within === undefined ? undefined : { within })
    // All a program prints is marked as the page's, once: its heading is not.
    const whole = outlineText(seen)
    const [, where = '', ...lines] = folded(whole).split('\n')
    const isPart = within !== undefined
    const shown = isPart ? lines.join('\n') : [where, ...lines].join('\n')
    const { epoch } = seen
    work.watch.looked({ key: work.place.name(), whole: isPart ? null : whole, shown, epoch })
    return shown
  },
  all: async (what?: unknown) => thingsOf(await work.parts(what, 'all'), does),
  one: async (what?: unknown) => likeliest(await work.parts(what, 'any'), what, does),
  has: (what: unknown) => isThere(work, what),
  text: async (part?: unknown) => {
    // Of a part they are what its things say; of all the window the app tells them in one trip.
    if (part !== undefined) return (await work.tree(part, true)).parts.map(textOf).join('\n')
    work.watch.goesOn()
    await work.watch.lands(work.page)
    return (await work.page.read(0, MOST_TEXT)).text
  },
  menu: async (words: unknown = '') => {
    const paths = (await work.page.commands?.()) ?? []
    if (words instanceof RegExp) return paths.filter((path) => path.search(words) >= 0)
    const parts = String(words).toLowerCase().split(/\s+/).filter(Boolean)
    return paths.filter((path) => parts.every((word) => path.toLowerCase().includes(word)))
  },
  shot: async () => {
    work.watch.goesOn()
    work.watch.pictured(await work.place.shoot())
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
  find: (what: unknown, part?: unknown) =>
    work.doing(`find ${saidOf(what)}`, null, async (acting) => {
      if (what instanceof RegExp || isWanted(what)) return broughtIn(work, acting, what, part)
      const call = await callIn(work, acting, part)
      const { said, missed } = await sought(call, wordsOf(what, 'find'), work.watch.soon())
      return missed ? new Unmet(said) : true
    }),
  wait: (what: unknown, seconds: unknown = WAIT) => waited(work, what, seconds),
})

type Named = Readonly<Record<string, (...args: readonly unknown[]) => unknown>>

/** The same functions, each with a `Work` of its own as it is called. */
const afresh = <T extends object>(make: (work: Work) => T, begun: () => Work, like: T): T =>
  Object.fromEntries(
    Object.keys(like).map((name) => [
      name,
      (...args: readonly unknown[]) => (make(begun()) as unknown as Named)[name]?.(...args),
    ]),
  ) as T

/** The functions for one app: `click`, `all` and the rest. `calling`: the run that calls one now. */
export function namesOf(place: Place, calling: () => Watch): Readonly<Record<string, unknown>> {
  const kept = new Kept()
  const begun = () => new Work(place, calling(), kept)
  const like = new Work(place, null, kept)
  // A thing that one program was given another may press.
  const does = afresh(doesOf, begun, doesOf(like))
  const { show: _show, ...acts } = does
  const looks = (work: Work) => looksOf(work, does)
  return {
    ...acts,
    ...afresh(movesOf, begun, movesOf(like)),
    ...afresh(looks, begun, looks(like)),
  }
}

/** An app as a program holds one: its name, and its functions. */
export const handleOf = (place: Place, calling: () => Watch): object =>
  Object.freeze({
    ...namesOf(place, calling),
    get name() {
      return place.name()
    },
    get [TOLD]() {
      return `the app ${place.name()}`
    },
  })
