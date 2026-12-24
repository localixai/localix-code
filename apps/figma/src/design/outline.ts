/**
 * Layers in words, for an agent that builds or judges a design: a line a layer (its kind, name,
 * id, size and place in its parent) and under it only what it sets: its auto layout, paints,
 * corners, effects, its text with its type, the component an instance is of, and the names of the
 * styles and variables behind the values, which are what a project's own tokens are found by.
 * Hidden layers are left out. A large tree is cut, breadth first: what is left out is said with
 * the id to ask for it by, never dropped in silence.
 */
import type { Layer, Names } from './layer.ts'
import { effects, isRecord, numberOf, paints, short, sides, variableNote } from './layer.ts'

export interface Limits {
  /** The most layers one outline writes. */
  readonly layers: number
  /** The most characters of one layer's text. */
  readonly text: number
}

const LIMITS: Limits = { layers: 300, text: 600 }

const AXIS: Readonly<Record<string, string>> = {
  HORIZONTAL: 'row',
  VERTICAL: 'column',
  GRID: 'grid',
}
/** A layer in a row or column that stands at a place of its own. */
const FREE: ReadonlySet<unknown> = new Set(['ABSOLUTE'])
const ALIGN: Readonly<Record<string, string>> = {
  MIN: 'start',
  MAX: 'end',
  CENTER: 'center',
  SPACE_BETWEEN: 'space-between',
  BASELINE: 'baseline',
}

/** A layer's words quoted, a line break in them kept as `\n`. */
const quoted = (text: string): string => JSON.stringify(text)

function layout(layer: Layer): string | null {
  const axis = AXIS[String(layer['layoutMode'])]
  if (axis === undefined) return null
  const gap = numberOf(layer['itemSpacing'])
  const padding = sides([
    layer['paddingTop'],
    layer['paddingRight'],
    layer['paddingBottom'],
    layer['paddingLeft'],
  ])
  const main = ALIGN[String(layer['primaryAxisAlignItems'])]
  const cross = ALIGN[String(layer['counterAxisAlignItems'])]
  return [
    axis,
    layer['layoutWrap'] === 'WRAP' ? 'wrap' : null,
    // Spread along the axis, the gap is what is left over, not the number the layer keeps.
    gap !== null && gap !== '0' && main !== 'space-between' ? `gap ${gap}` : null,
    padding === null ? null : `padding ${padding}`,
    main === undefined || main === 'start' ? null : `justify ${main}`,
    cross === undefined || cross === 'start' ? null : `align ${cross}`,
  ]
    .filter((part) => part !== null)
    .join(', ')
}

function sizing(layer: Layer): string | null {
  const said = (['Horizontal', 'Vertical'] as const).flatMap((axis) => {
    const how = layer[`layoutSizing${axis}`]
    if (how !== 'FILL' && how !== 'HUG') return []
    return [`${axis === 'Horizontal' ? 'width' : 'height'} ${how.toLowerCase()}`]
  })
  return said.length === 0 ? null : said.join(', ')
}

function corners(layer: Layer): string | null {
  const one = numberOf(layer['cornerRadius'])
  if (one !== null && one !== 'mixed') return one === '0' ? null : one
  return sides([
    layer['topLeftRadius'],
    layer['topRightRadius'],
    layer['bottomRightRadius'],
    layer['bottomLeftRadius'],
  ])
}

function lineHeight(value: unknown): string {
  if (!isRecord(value) || typeof value['value'] !== 'number') return ''
  return `/${short(value['value'])}${value['unit'] === 'PERCENT' ? '%' : ''}`
}

function font(layer: Layer): string | null {
  const name = layer['fontName']
  // Text alone has a font.
  if (name === undefined) return null
  const face = isRecord(name) ? `${String(name['family'])} ${String(name['style'])}` : 'mixed fonts'
  const align = layer['textAlignHorizontal']
  const side = typeof align === 'string' && align !== 'LEFT' ? `, ${align.toLowerCase()}` : ''
  return `${face} ${numberOf(layer['fontSize']) ?? ''}${lineHeight(layer['lineHeight'])}${side}`
}

function words(layer: Layer, most: number): string | null {
  const text = layer['characters']
  if (typeof text !== 'string') return null
  if (text.length <= most) return quoted(text)
  return `${quoted(text.slice(0, most))} and ${text.length - most} more characters`
}

async function stroke(layer: Layer, names: Names): Promise<string | null> {
  const said = await paints(names, layer['strokes'])
  return said === null ? null : `${said} ${numberOf(layer['strokeWeight']) ?? ''}`.trimEnd()
}

/** The names of the styles a layer takes: its own words for a colour, a type or an effect. */
async function styles(layer: Layer, names: Names): Promise<string | null> {
  const ids = ['textStyleId', 'fillStyleId', 'strokeStyleId', 'effectStyleId']
    .map((key) => layer[key])
    .filter((id): id is string => typeof id === 'string' && id !== '')
  const said = await Promise.all(ids.map((id) => names.style(id)))
  const known = said.filter((name) => name !== null)
  return known.length === 0 ? null : known.join(', ')
}

/** The variables a layer's sizes are bound to (`itemSpacing (space/4)`); its paints say theirs. */
async function variables(layer: Layer, names: Names): Promise<string | null> {
  const bound = layer['boundVariables']
  if (!isRecord(bound)) return null
  const own = Object.entries(bound).filter(([key]) => key !== 'fills' && key !== 'strokes')
  const said = await Promise.all(
    own.map(async ([key, alias]) => ({ key, note: await variableNote(names, alias) })),
  )
  const known = said.filter(({ note }) => note !== '').map(({ key, note }) => `${key}${note}`)
  return known.length === 0 ? null : known.join(', ')
}

async function component(layer: Layer, names: Names): Promise<string | null> {
  const properties = layer['componentProperties']
  // An instance alone has a component's properties, if only an empty list of them.
  if (properties === undefined) return null
  const name = await names.component(layer)
  const said = isRecord(properties)
    ? Object.entries(properties).flatMap(([key, property]) => {
        const value = isRecord(property) ? property['value'] : null
        // Figma ends a property's name with the id it keeps it by.
        const own = key.split('#')[0] ?? key
        return isRecord(property) && property['type'] !== 'INSTANCE_SWAP'
          ? [`${own}=${String(value)}`]
          : []
      })
    : []
  if (name === null && said.length === 0) return null
  return [name ?? 'unknown', ...said].join(', ')
}

/** What a layer sets, one a line, in the order a stylesheet would have it. */
async function facts(layer: Layer, names: Names, limits: Limits): Promise<readonly string[]> {
  const opacity = numberOf(layer['opacity'])
  const all: readonly (readonly [string, string | null])[] = [
    ['component', await component(layer, names)],
    ['text', words(layer, limits.text)],
    ['font', font(layer)],
    ['layout', layout(layer)],
    ['sizing', sizing(layer)],
    ['position', FREE.has(layer['layoutPositioning']) ? 'out of the flow' : null],
    ['fill', await paints(names, layer['fills'])],
    ['stroke', await stroke(layer, names)],
    ['radius', corners(layer)],
    ['effect', effects(layer['effects'])],
    ['opacity', opacity === '1' ? null : opacity],
    ['styles', await styles(layer, names)],
    ['variables', await variables(layer, names)],
  ]
  return all.flatMap(([key, value]) => (value === null ? [] : [`${key}: ${value}`]))
}

function head(layer: Layer): string {
  const size = `${numberOf(layer['width']) ?? '?'}×${numberOf(layer['height']) ?? '?'}`
  const place = ` at ${numberOf(layer['x']) ?? '0'},${numberOf(layer['y']) ?? '0'}`
  return `${layer.type.toLowerCase()} ${quoted(layer.name)} [${layer.id}] ${size}${place}`
}

const shown = (layers: readonly Layer[] | undefined): readonly Layer[] =>
  (layers ?? []).filter((layer) => layer.visible !== false)

/** The layers written, taken breadth first, so a cut takes the deepest and not the last. */
function within(top: readonly Layer[], most: number): ReadonlySet<Layer> {
  const taken = new Set<Layer>()
  let level = top
  while (level.length > 0 && taken.size < most) {
    for (const layer of level.slice(0, most - taken.size)) taken.add(layer)
    level = level.filter((layer) => taken.has(layer)).flatMap((layer) => shown(layer.children))
  }
  return taken
}

/** The outline of `layers`, each with what is in it. */
export async function outline(
  layers: readonly Layer[],
  names: Names,
  limits: Limits = LIMITS,
): Promise<string> {
  const top = shown(layers)
  const taken = within(top, limits.layers)
  const write = async (layer: Layer, depth: number): Promise<readonly string[]> => {
    const pad = '  '.repeat(depth)
    const inside = shown(layer.children)
    const kept = inside.filter((child) => taken.has(child))
    const said = await facts(layer, names, limits)
    const left = inside.length - kept.length
    return [
      `${pad}${head(layer)}`,
      ...said.map((fact) => `${pad}  ${fact}`),
      ...(await Promise.all(kept.map((child) => write(child, depth + 1)))).flat(),
      ...(left > 0 ? [`${pad}  (${left} more inside: read [${layer.id}] by itself)`] : []),
    ]
  }
  const written = await Promise.all(
    top.filter((layer) => taken.has(layer)).map((layer) => write(layer, 0)),
  )
  const left = top.length - written.length
  return [...written.flat(), ...(left > 0 ? [`(${left} more layers on this page)`] : [])].join('\n')
}
