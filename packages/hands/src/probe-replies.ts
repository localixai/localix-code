/**
 * The probe's replies read at the edge (S18): each call's value checked for the shape its caller
 * needs before anything uses it, so a page that broke the probe, or a probe of another version,
 * is an error that says so, never a value taken on trust.
 */
import type { Control } from './controls.ts'
import type { Snapshot } from './interact.ts'
import type { PageText } from './reading.ts'

type Loose = Readonly<Record<string, unknown>>

const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const str = (value: Loose, key: string): string => {
  const found = value[key]
  if (typeof found !== 'string') throw new Error(`the probe's reply has no \`${key}\``)
  return found
}

const count = (value: Loose, key: string): number => {
  const found = value[key]
  if (typeof found !== 'number' || !Number.isFinite(found)) {
    throw new Error(`the probe's reply has no \`${key}\``)
  }
  return found
}

function control(value: unknown): Control {
  if (!isObject(value)) throw new Error("the probe's reply has a control that is no object")
  const base = { ref: str(value, 'ref'), role: str(value, 'role'), name: str(value, 'name') }
  return value['dialog'] === true ? { ...base, dialog: true } : base
}

/** The `snapshot` call's value. */
export function readSnapshot(value: unknown): Snapshot {
  if (value === null) throw new Error('the page has no body yet')
  if (!isObject(value) || !Array.isArray(value['elements'])) {
    throw new Error("the probe's snapshot is not one")
  }
  return {
    epoch: str(value, 'epoch'),
    url: str(value, 'url'),
    title: str(value, 'title'),
    outline: str(value, 'outline'),
    elements: value['elements'].map(control),
  }
}

/** The `read` call's value. */
export function readPageText(value: unknown): PageText {
  if (!isObject(value)) throw new Error("the probe's text is not one")
  return { text: str(value, 'text'), offset: count(value, 'offset'), total: count(value, 'total') }
}

/** The `keys` call's value: how many keys were pressed. */
export function readPressed(value: unknown): number {
  if (!isObject(value)) throw new Error("the probe's keys reply is not one")
  return count(value, 'pressed')
}

/** The `settle` call's value: whether the page said it is leaving for another document. */
export const readNavigating = (value: unknown): boolean =>
  isObject(value) && value['navigating'] === true

/** The `locate` call's value: where an element sits, in the viewport's CSS pixels. */
export function readRect(value: unknown): { x: number; y: number; width: number; height: number } {
  if (!isObject(value)) throw new Error("the probe's place of the element is not one")
  return {
    x: count(value, 'x'),
    y: count(value, 'y'),
    width: count(value, 'width'),
    height: count(value, 'height'),
  }
}

/** The `wait` call's value: whether the text showed, and after how long. */
export function readWaited(value: unknown): { shown: boolean; ms: number } {
  if (!isObject(value) || typeof value['shown'] !== 'boolean') {
    throw new Error("the probe's wait reply is not one")
  }
  return { shown: value['shown'], ms: count(value, 'ms') }
}

/** The `selection` call's value: the person's selection as text. */
export function readSelection(value: unknown): string {
  if (typeof value !== 'string') throw new Error("the probe's selection is no text")
  return value
}
