/**
 * Refs: the name an action knows an element by (`e12`), the document they hold in, and the
 * element a ref named found again after the page rendered it anew.
 */
import { MAX_ELEMENTS, offered } from './controls'
import { dayOf, labelOf } from './names'
import { subframes } from './frames'
import { type Loose } from './seen'

const ids = new WeakMap<Element, number>()
export const nodes = new Map<number, Loose>()
let next = 1
export const refOf = (e: Loose): string => {
  let id = ids.get(e)
  if (id === undefined) {
    id = next++
    ids.set(e, id)
  }
  nodes.set(id, e)
  return 'e' + id
}
export const nodeOf = (ref: unknown): Loose | undefined => nodes.get(Number(String(ref).slice(1)))
// Which document this is, read once as the probe starts in it: WebKit works the time origin out
// again from the wall clock on each read, so a later read can differ by a millisecond on the
// same page, and a ref would then be refused as stale.
const EPOCH = String(performance.timeOrigin)
export const epoch = (): string => EPOCH

// What each control of the latest snapshot was: its role and name, and its place among the
// controls of both. A page that renders its controls again (a framework's list) replaces a node
// with its equal; the ref then finds the equal in the same place, while there are as many.
// Kept for the latest refs (an earlier snapshot's still act), the oldest dropped past MARKS.
const MARKS = 2000
interface Mark {
  readonly key: string
  readonly nth: number
  readonly of: number | undefined
}
const marks = new Map<string, Mark>()
export function mark(
  elements: readonly { readonly ref: string; readonly role: string; readonly name: string }[],
): void {
  const counts = new Map<string, number>()
  const now = elements.map(({ ref, role, name }) => {
    const key = `${role}\n${name}`
    const nth = counts.get(key) ?? 0
    counts.set(key, nth + 1)
    return [ref, { key, nth }] as const
  })
  for (const [ref, m] of now) {
    marks.delete(ref)
    marks.set(ref, { ...m, of: counts.get(m.key) })
  }
  for (const ref of marks.keys()) {
    if (marks.size <= MARKS) break
    marks.delete(ref)
  }
}
export function again(ref: string | undefined): Loose | null {
  const m = ref === undefined ? undefined : marks.get(ref)
  if (!m || ref === undefined) return null
  const equals: Loose[] = []
  let n = 0
  for (const { e, role } of offered(subframes())) {
    if (n++ >= MAX_ELEMENTS) break
    if (`${role}\n${dayOf(e, labelOf(e))}` === m.key) equals.push(e)
  }
  const e = equals.length === m.of ? (equals[m.nth] ?? null) : null
  if (e) {
    ids.set(e, Number(ref.slice(1)))
    nodes.set(Number(ref.slice(1)), e)
  }
  return e
}
