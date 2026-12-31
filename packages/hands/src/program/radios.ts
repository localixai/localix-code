/**
 * A choice among radio buttons as a field like any other: its words are those of the group they stand in, and what it takes is one of them by its own,
 * `fill({ Delivery: 'Express' })`, `select('Delivery', 'Express')`.
 */
import { named } from '../controls.ts'
import type { Part } from './tree.ts'
import { controlsOf, flat } from './tree.ts'

/** The button of that group that is called so; null, there is no such group. It throws where the group has none. */
export function radioIn(parts: readonly Part[], group: string, option: string): string | null {
  const at = named(controlsOf(parts), group, 'in')
  if (!('ref' in at)) return null
  const inside = flat(parts).find(({ ref }) => ref === at.ref)?.kids ?? []
  const radios = controlsOf(inside).filter(({ role }) => role === 'radio')
  if (radios.length === 0) return null
  const one = named(radios, option, 'type')
  if ('ref' in one) return one.ref
  const has = radios.map(({ name }) => `“${name}”`).join(', ')
  throw new Error(`“${group}” has no “${option}”, only ${has}`)
}
