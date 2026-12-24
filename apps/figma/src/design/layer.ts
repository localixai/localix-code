/**
 * What an outline reads of a Figma layer, and how each value is written: the part of Figma's node
 * this plugin uses, as plain shapes, so the reading is tested with no Figma. A property a kind of
 * layer does not have is absent; one that differs along a layer (Figma's `mixed`, a symbol) is
 * said as "mixed". Values are written as a stylesheet would have them.
 */

interface Rgb {
  readonly r: number
  readonly g: number
  readonly b: number
}

/** A layer as Figma has it, as far as it is read here. */
export interface Layer {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly visible?: boolean
  readonly children?: readonly Layer[]
  readonly [property: string]: unknown
}

/** The names behind the ids a layer carries, which only the file knows. */
export interface Names {
  readonly style: (id: string) => Promise<string | null>
  readonly variable: (id: string) => Promise<string | null>
  readonly component: (layer: Layer) => Promise<string | null>
}

const MIXED = 'mixed'

export const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A number with no more than two decimals, and none it does not need. */
export const short = (value: number): string => String(Math.round(value * 100) / 100)

export const numberOf = (value: unknown): string | null =>
  typeof value === 'number' ? short(value) : typeof value === 'symbol' ? MIXED : null

const isRgb = (value: unknown): value is Rgb =>
  isRecord(value) && ['r', 'g', 'b'].every((part) => typeof value[part] === 'number')

const channel = (value: number): string =>
  Math.round(Math.min(1, Math.max(0, value)) * 255)
    .toString(16)
    .padStart(2, '0')

/** `#rrggbb`, with its alpha as two more digits where it is not opaque. */
export function colour(value: unknown, opacity = 1): string | null {
  if (!isRgb(value)) return null
  const own = (value as { readonly a?: unknown }).a
  const alpha = (typeof own === 'number' ? own : 1) * opacity
  const base = `#${channel(value.r)}${channel(value.g)}${channel(value.b)}`
  return alpha >= 1 ? base : `${base}${channel(alpha)}`
}

/** The variable a paint or a property is bound to, by its id. */
const boundTo = (bound: unknown): string | null => {
  const alias: unknown = Array.isArray(bound) ? bound[0] : bound
  return isRecord(alias) && typeof alias['id'] === 'string' ? alias['id'] : null
}

/** `(name)` of the variable `bound` leads to, or nothing. */
export async function variableNote(names: Names, bound: unknown): Promise<string> {
  const id = boundTo(bound)
  const name = id === null ? null : await names.variable(id)
  return name === null ? '' : ` (${name})`
}

async function paint(names: Names, value: unknown): Promise<string | null> {
  if (!isRecord(value) || value['visible'] === false) return null
  const opacity = typeof value['opacity'] === 'number' ? value['opacity'] : 1
  const bound = isRecord(value['boundVariables']) ? value['boundVariables']['color'] : null
  if (value['type'] === 'SOLID') {
    const said = colour(value['color'], opacity)
    return said === null ? null : `${said}${await variableNote(names, bound)}`
  }
  if (Array.isArray(value['gradientStops'])) {
    const stops = value['gradientStops']
      .filter(isRecord)
      .map((stop) => `${colour(stop['color'], opacity)} ${short(Number(stop['position']) * 100)}%`)
    const kind = String(value['type']).replace('GRADIENT_', '').toLowerCase()
    return `${kind}-gradient(${stops.join(', ')})`
  }
  return String(value['type']).toLowerCase()
}

/** The paints of a fill or a stroke that show, in their order; null for none. */
export async function paints(names: Names, value: unknown): Promise<string | null> {
  if (typeof value === 'symbol') return MIXED
  if (!Array.isArray(value)) return null
  const said = await Promise.all(value.map((one) => paint(names, one)))
  const shown = said.filter((one) => one !== null)
  return shown.length === 0 ? null : shown.join(', ')
}

/** An effect as a stylesheet would have it. */
function effect(value: unknown): string | null {
  if (!isRecord(value) || value['visible'] === false) return null
  const radius = numberOf(value['radius']) ?? '0'
  const offset = value['offset']
  if (!isRecord(offset))
    return `${String(value['type']).toLowerCase().replaceAll('_', '-')} ${radius}`
  const inner = value['type'] === 'INNER_SHADOW' ? 'inset ' : ''
  const spread = numberOf(value['spread']) ?? '0'
  const at = `${numberOf(offset['x']) ?? '0'} ${numberOf(offset['y']) ?? '0'}`
  return `${inner}shadow ${at} ${radius} ${spread} ${colour(value['color']) ?? ''}`.trimEnd()
}

export function effects(value: unknown): string | null {
  if (!Array.isArray(value)) return null
  const shown = value.map(effect).filter((one) => one !== null)
  return shown.length === 0 ? null : shown.join(', ')
}

/** Four sides as a stylesheet writes them: one value, two, or all four; null when all are zero. */
export function sides(values: readonly unknown[]): string | null {
  const [top = '0', right = '0', bottom = '0', left = '0'] = values.map(
    (one) => numberOf(one) ?? '0',
  )
  if ([top, right, bottom, left].every((one) => one === '0')) return null
  if (top === right && right === bottom && bottom === left) return top
  if (top === bottom && right === left) return `${top} ${right}`
  return `${top} ${right} ${bottom} ${left}`
}
