/**
 * A window as things that stand in one another, for a program that goes through them: what an outline says in words, as
 * fields. It comes from whatever reads the window, and is read here at the edge (S18) with nothing taken on trust.
 */
import type { Control } from '../control.ts'

/** One thing of a window. */
export interface Part {
  readonly role: string
  readonly name: string
  readonly value: string
  /** What it says of itself: `checked`, `selected`, `disabled`, `focused`, `expanded`. */
  readonly states: readonly string[]
  /** What it is acted on by; null, it is only read. */
  readonly ref: string | null
  /** It is scrolled out of sight. */
  readonly away: boolean
  /** Other things stand in it. */
  readonly holds: boolean
  /** It is in a dialog that lies over the rest; `loose`: that leaves the rest in reach. */
  readonly dialog: boolean
  readonly loose: boolean
  readonly kids: readonly Part[]
}

export interface Tree {
  readonly epoch: string
  readonly parts: readonly Part[]
  /** There is more there than was gone through. */
  readonly cut: boolean
}

type Raw = Readonly<Record<string, unknown>>

const isRaw = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const words = (value: unknown): string => (typeof value === 'string' ? value : '')
const each = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

/** So deep a window is gone into. */
const DEEP = 200

function partsOf(value: unknown, deep: number): readonly Part[] {
  if (deep > DEEP) return []
  return each(value)
    .filter(isRaw)
    .flatMap((raw) => {
      const kids = partsOf(raw['k'], deep + 1)
      // What only stands round others is nothing by itself.
      if (raw['r'] === undefined) return kids
      const ref = words(raw['e'])
      const part: Part = {
        role: words(raw['r']),
        name: words(raw['n']),
        value: words(raw['v']),
        states: each(raw['s']).map(words),
        ref: ref === '' ? null : ref,
        away: raw['a'] === true,
        holds: kids.length > 0,
        dialog: raw['d'] === true,
        loose: raw['l'] === true,
        kids,
      }
      for (const kid of kids) above.set(kid, part)
      return [part]
    })
}

/** What each part stands in. */
const above = new WeakMap<Part, Part>()

/** What is pressed where somebody presses the words in it. */
const PRESSED: ReadonlySet<string> = new Set([
  'button',
  'link',
  'row',
  'cell',
  'tab',
  'option',
  'menuitem',
  'checkbox',
  'switch',
  'radio',
])

/** What a press on a part is a press on: itself, or, of words that are only read, the nearest thing they stand in that takes one; null, none does. */
export function pressedAt(part: Part): Part | null {
  if (part.ref !== null) return part
  let around = above.get(part)
  while (around !== undefined && (around.ref === null || !PRESSED.has(around.role)))
    around = above.get(around)
  return around ?? null
}

/** Those that are so and can be reached: while a dialog lies over a window only what is in the dialog, unless it leaves the rest in reach and has none. */
export function inReach(all: readonly Part[], is: (part: Part) => boolean): readonly Part[] {
  const over = all.filter(({ dialog }) => dialog)
  if (over.length === 0) return all.filter(is)
  const found = over.filter(is)
  return found.length === 0 && over.some(({ loose }) => loose) ? all.filter(is) : found
}

/** The answer of whoever reads the window; it throws where that is none. */
export function readTree(answer: unknown): Tree {
  if (!isRaw(answer) || !Array.isArray(answer['tree']) || typeof answer['epoch'] !== 'string')
    throw new Error('the window could not be read')
  return { epoch: answer['epoch'], parts: partsOf(answer['tree'], 0), cut: answer['cut'] === true }
}

/** Every part, each before what stands in it. */
export const flat = (parts: readonly Part[]): readonly Part[] =>
  parts.flatMap((part) => [part, ...flat(part.kids)])

/** Those of them that stand in no other of them. */
export function outermost(all: readonly Part[]): readonly Part[] {
  const inside = new Set(all.flatMap(({ kids }) => flat(kids)))
  return all.filter((part) => !inside.has(part))
}

/** So much of what a thing says it is told by. */
const SHORT = 60

export function shortOf(part: Part): string {
  const said = part.name === '' ? textOf(part) : part.name
  return said.length > SHORT ? `${said.slice(0, SHORT)}…` : said
}

/** All the words in it. */
export function textOf(part: Part): string {
  const own = part.name === '' ? part.value : part.name
  const inside = part.kids.map(textOf).filter((said) => said !== '' && !own.includes(said))
  return [own, ...inside].filter((said) => said !== '').join(' ')
}

/** Its parts as the controls an act is told of: a control inside a row with that row's words. */
export function controlsOf(parts: readonly Part[], row = ''): readonly Control[] {
  return parts.flatMap((part) => {
    const here = part.role === 'row' ? textOf(part) : row
    const own: Control[] =
      part.ref === null
        ? []
        : [
            {
              ref: part.ref,
              role: part.role,
              name: part.name,
              ...(part.away ? { away: true } : {}),
              ...(row === '' || row === part.name ? {} : { of: row.slice(0, 80) }),
              ...(part.name === '' && part.value !== '' ? { says: part.value.slice(0, 80) } : {}),
            },
          ]
    return [...own, ...controlsOf(part.kids, here)]
  })
}

/** So much of what stands before a thing is told. */
const BEFORE = 50

/** The parts called `name`, as `all` finds them, each with the words or the heading it stands after. */
export function namesakes(
  parts: readonly Part[],
  name: string,
): readonly { readonly part: Part; readonly after: string }[] {
  const wanted = name.trim().toLowerCase()
  let after = ''
  return flat(parts).flatMap((part) => {
    const said = part.name === '' ? textOf(part) : part.name
    if (said.toLowerCase().includes(wanted)) return [{ part, after }]
    if (READ.has(part.role) && said !== '')
      after = said.length > BEFORE ? `…${said.slice(-BEFORE)}` : said
    return []
  })
}

const READ: ReadonlySet<string> = new Set(['text', 'heading'])
