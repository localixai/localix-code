/**
 * Several fields of a form, each by its words: `fill({ 'Full name': 'Ada', Country: 'Greece' })`. All of them are found in one look at it, and the person is asked once, of all of it.
 */
import { Stop } from '@localix-code/program'

import { actOn } from '../acting.ts'
import type { Acting, Target } from '../acting.ts'
import { named } from '../controls.ts'
import { quoted } from './sought.ts'
import { controlsOf } from './tree.ts'
import type { Work } from './work.ts'

type Field = readonly [words: string, value: string]

/** Those that are there are written first, in their order: they may bring the others. */
async function sorted(work: Work, all: readonly Field[]) {
  const { epoch, parts } = await work.tree()
  const controls = controlsOf(parts)
  const seen: { readonly field: Field; readonly to: Target }[] = []
  const left: Field[] = []
  for (const field of all) {
    const at = named(controls, field[0], 'type')
    if ('ref' in at) {
      if (at.near !== undefined) work.watch.took(field[0], at.near)
      seen.push({ field, to: { ref: at.ref, epoch } })
    } else left.push(field)
  }
  return { seen, left }
}

/** Fills them in; those that are none are told of together, once the rest are written. */
export async function filledIn(
  work: Work,
  all: readonly Field[],
  asks: string | null,
): Promise<void> {
  const about = all.map(([words, value]) => `${quoted(words)}: ${quoted(value)}`).join(', ')
  let isAsked = asks === null
  const put = async ([words, value]: Field, to: Target): Promise<void> => {
    const isFirst = !isAsked
    isAsked = true
    const act = async ({ page }: Acting) => {
      const { adds } = await actOn(page, 'type', to, value)
      if (adds !== undefined) work.watch.adds(adds)
      return to.ref
    }
    const said = `fill ${quoted(value.slice(0, 40))} into ${quoted(words)}`
    await work.doing(said, isFirst ? asks : null, act, isFirst ? about : undefined)
  }
  const { seen, left } = await sorted(work, all)
  for (const { field, to } of seen) await put(field, to)
  const none: string[] = []
  for (const field of left) {
    // The first of them was waited for, and nothing has come.
    const late = none.length === 0 ? undefined : 0
    const to = await work.meant(field[0], 'type', late).catch((error: unknown) => {
      if (error instanceof Stop) throw error
      none.push(error instanceof Error ? error.message : String(error))
      return null
    })
    if (to !== null) await put(field, to)
  }
  if (none.length > 0) throw new Error(none.join('\n'))
}
