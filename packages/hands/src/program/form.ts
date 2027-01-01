/**
 * Fields of a form, each by its words: `fill({ 'Full name': 'Ada', Country: 'Greece' })`. All of them are found in one look at it, and the person is asked once, of all of it.
 */
import { Stop } from '@localix-code/program'

import { actOn } from '../acting.ts'
import type { Acting, Target } from '../acting.ts'
import type { Control } from '../control.ts'
import { isField, named } from '../controls.ts'
import type { Named } from '../controls.ts'
import { radioIn } from './radios.ts'
import { quoted } from './sought.ts'
import { controlsOf } from './tree.ts'
import type { Work } from './work.ts'

export type Field = readonly [words: string, value: string]

/** Where a field's value goes, and what is put there: of radio buttons one is set. */
interface Put {
  readonly field: Field
  readonly to: Target
  readonly value: string
}

/** Those that are there are written first, in their order: they may bring the others. `none`: why one can be none. */
async function sorted(work: Work, all: readonly Field[]) {
  const { epoch, parts } = await work.tree()
  const controls = controlsOf(parts)
  const fields = new Set(controls.filter(isField).map(({ ref }) => ref))
  const seen: Put[] = []
  const left: Field[] = []
  const none: string[] = []
  for (const field of all) {
    const [words, value] = field
    const at = calledBy(controls, words, value)
    const isCalled = 'ref' in at && at.near === undefined && fields.has(at.ref)
    try {
      // A group of the very words is meant before a field that only has them among its own.
      const radio = isCalled ? null : radioIn(parts, words, value)
      if (radio !== null) seen.push({ field, to: { ref: radio, epoch }, value: 'true' })
      else if ('ref' in at) {
        if (at.near !== undefined) work.watch.took(words, at.near)
        seen.push({ field, to: { ref: at.ref, epoch }, value })
      } else left.push(field)
    } catch (error) {
      none.push(messageOf(error))
    }
  }
  return { seen, left, none }
}

/** What is ticked and not written in. */
const TICKED = /^(checkbox|switch|radio)$/

/** The field of those words; of a field and a box that are called the same the value tells which is meant. */
function calledBy(controls: readonly Control[], words: string, value: string): Named {
  const at = named(controls, words, 'type')
  if ('ref' in at || at.none === true) return at
  const isTick = value === 'true' || value === 'false'
  const one = named(
    controls.filter(({ role }) => TICKED.test(role) === isTick),
    words,
    'type',
  )
  return 'ref' in one ? one : at
}

const WHOLE = 'form: '
/** Why a field was not written. With the last of them all are looked at, and what is told then names the one it is of. */
const saidOf = (words: string, why: string): string =>
  why.startsWith(WHOLE) ? why.slice(WHOLE.length) : `${quoted(words)}: ${why}`

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Fills them in; those that are none are told of together, once the rest are written. */
export async function filledIn(
  work: Work,
  all: readonly Field[],
  asks: string | null,
): Promise<void> {
  // One field is asked about by what it is, as any act is.
  const about =
    all.length === 1
      ? undefined
      : all.map(([words, value]) => `${quoted(words)}: ${quoted(value)}`).join(', ')
  let isAsked = asks === null
  const put = async ({ field: [words, given], to, value }: Put, more = false): Promise<void> => {
    const isFirst = !isAsked
    isAsked = true
    const act = async ({ page }: Acting) => {
      const { adds } = await actOn(page, 'type', to, { value, more })
      if (adds !== undefined) work.watch.adds(adds)
      return to.ref
    }
    const said = `fill ${quoted(given.slice(0, 40))} into ${quoted(words)}`
    await work.doing(said, isFirst ? asks : null, act, isFirst ? about : undefined)
  }
  const { seen, left, none } = await sorted(work, all)
  for (const [at, one] of seen.entries()) {
    const isWord = !isAsked
    await put(one, at < seen.length - 1).catch((error: unknown) => {
      // What they were asked about all of it is no matter of one field.
      if (error instanceof Stop || isWord) throw error
      none.push(all.length === 1 ? messageOf(error) : saidOf(one.field[0], messageOf(error)))
    })
  }
  let isLate = false
  for (const field of left) {
    // The first of them was waited for, and nothing has come.
    const to = await work
      .meant(field[0], 'type', isLate ? 0 : undefined)
      .catch((error: unknown) => {
        if (error instanceof Stop) throw error
        none.push(messageOf(error))
        isLate = true
        return null
      })
    if (to !== null) await put({ field, to, value: field[1] })
  }
  if (none.length > 0) throw new Error(none.join('\n'))
}
