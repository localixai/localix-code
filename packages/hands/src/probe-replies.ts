/**
 * The probe's replies read at the edge (S18): each call's value checked for the shape its caller
 * needs before anything uses it, so a page that broke the probe, or a probe of another version,
 * is an error that says so, never a value taken on trust.
 */
import type { Control } from './control.ts'
import type { Acted, Snapshot, Sought, Stand } from './page.ts'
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
  return {
    ref: str(value, 'ref'),
    role: str(value, 'role'),
    name: str(value, 'name'),
    ...(typeof value['says'] === 'string' ? { says: value['says'] } : {}),
    ...(value['dialog'] === true ? { dialog: true } : {}),
    ...(value['loose'] === true ? { loose: true } : {}),
    ...(value['leads'] === true ? { leads: true } : {}),
    ...(value['away'] === true ? { away: true } : {}),
    ...(value['holds'] === true ? { holds: true } : {}),
    ...(Array.isArray(value['parts'])
      ? { parts: value['parts'].filter((part) => typeof part === 'string') }
      : {}),
    ...(typeof value['of'] === 'string' ? { of: value['of'] } : {}),
    ...(typeof value['to'] === 'string' ? { to: value['to'] } : {}),
  }
}

/** The `act` call's value: what a dropdown the page drew itself is, when the act was a choice in
 *  one; and what there is to say of an act that was done. */
export function readActed(value: unknown): Acted {
  if (!isObject(value)) return {}
  const { drawn, adds } = value
  const told = typeof adds === 'string' ? { adds } : {}
  if (!isObject(drawn)) return told
  return { ...told, drawn: { open: drawn['open'] === true, typed: drawn['typed'] === true } }
}

/** The `scroll` call's value: where the pane stands now, in screens of it. */
export function readStand(value: unknown): Stand {
  if (!isObject(value)) throw new Error("the probe's scroll reply is not one")
  return { moved: value['moved'] === true, at: count(value, 'at'), of: count(value, 'of') }
}

/** The `seek` call's value: whether the text is in sight now. */
export function readSought(value: unknown): Sought {
  if (!isObject(value)) throw new Error("the probe's look for a text is not one")
  const how = (['here', 'folded', 'none', 'late'] as const).find((one) => one === value['found'])
  if (how === undefined) throw new Error("the probe's look for a text is not one")
  return { found: how, screens: count(value, 'screens') }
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
    ...(isObject(value['stand']) ? { stand: readStand(value['stand']) } : {}),
    ...(value['cut'] === true ? { cut: true } : {}),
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

/** The `settle` call's value: whether the page said it is leaving for another document, and what a
 *  real press hit instead of its target, when the page moved under it. */
export function readSettled(value: unknown): { navigating: boolean; strayed: string | null } {
  if (!isObject(value)) return { navigating: false, strayed: null }
  const { strayed } = value
  return {
    navigating: value['navigating'] === true,
    strayed: typeof strayed === 'string' ? strayed : null,
  }
}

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
