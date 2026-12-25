/**
 * A look set on a layer of the file (`design/spec.ts`), one drawn now or one that was there: the one
 * place that knows in which order Figma takes these, and which kinds of layer have which. What a
 * layer cannot have is refused in words, never passed over: the agent asked for it.
 */
import type { Colour, Look, Shadow, Size } from '../design/spec.ts'
import type { Fonts } from './fonts.ts'

const paint = ({ r, g, b, a }: Colour): SolidPaint => ({
  type: 'SOLID',
  color: { r, g, b },
  opacity: a,
})
const paints = (colour: Colour | null): readonly SolidPaint[] =>
  colour === null ? [] : [paint(colour)]

const dropShadow = ({ x, y, blur, spread, colour }: Shadow): DropShadowEffect => ({
  type: 'DROP_SHADOW',
  offset: { x, y },
  radius: blur,
  spread,
  color: colour,
  visible: true,
  blendMode: 'NORMAL',
})

const LAYOUTS = { row: 'HORIZONTAL', column: 'VERTICAL', none: 'NONE' } as const
const MAIN = {
  start: 'MIN',
  center: 'CENTER',
  end: 'MAX',
  'space-between': 'SPACE_BETWEEN',
} as const
const CROSS = { start: 'MIN', center: 'CENTER', end: 'MAX' } as const
const TEXT_SIDES = { left: 'LEFT', center: 'CENTER', right: 'RIGHT' } as const
const SIZINGS = { fill: 'FILL', hug: 'HUG' } as const

/** A layer as an error names it: by its name, since one being drawn is gone again with its id. */
const called = (node: SceneNode): string => JSON.stringify(node.name)

/** Figma's least size of anything. */
const LEAST = 0.01

const isAuto = (node: BaseNode | null): boolean =>
  node !== null && 'layoutMode' in node && node.layoutMode !== 'NONE'

const isText = (node: SceneNode): node is TextNode => 'characters' in node

/** Whatever is set only on a layer that has it; else said which cannot. */
function having<K extends string>(
  node: SceneNode,
  key: K,
  what: string,
): Extract<SceneNode, { [P in K]: unknown }> {
  if (key in node) return node as Extract<SceneNode, { [P in K]: unknown }>
  throw new Error(`the ${node.type.toLowerCase()} ${called(node)} has no ${what}`)
}

/**
 * The layer's words and type; its fonts are loaded first, as Figma lets no text be set without. A
 * font or a weight is set run by run, each keeping what was not asked for: its weight, its family,
 * its slant.
 */
async function setText(node: SceneNode, look: Look, fonts: Fonts): Promise<string | null> {
  const { text, font, weight, size, lineHeight, textAlign } = look
  if ([text, font, weight, size, lineHeight, textAlign].every((one) => one === undefined))
    return null
  const layer = having(node, 'characters', 'text') as TextNode
  const empty = layer.characters === ''
  // An empty text has no run, and one font.
  const runs = empty
    ? [{ start: 0, end: 0, fontName: layer.fontName as FontName }]
    : layer.getStyledTextSegments(['fontName'])
  await Promise.all(runs.map(({ fontName }) => figma.loadFontAsync(fontName)))
  let instead: string | null = null
  if (font !== undefined || weight !== undefined) {
    const faces = await Promise.all(runs.map(({ fontName }) => fonts.face(fontName, look)))
    for (const [at, { start, end }] of runs.entries()) {
      const face = faces[at]
      if (face === undefined) continue
      if (empty) layer.fontName = face.name
      else layer.setRangeFontName(start, end, face.name)
      instead ??= face.instead
    }
  }
  if (size !== undefined) layer.fontSize = Math.max(1, size)
  if (lineHeight !== undefined) layer.lineHeight = { unit: 'PIXELS', value: lineHeight }
  if (textAlign !== undefined) layer.textAlignHorizontal = TEXT_SIDES[textAlign]
  if (text !== undefined) layer.characters = text
  return instead
}

/**
 * Turns a frame's layout, each size said as it was. Figma keeps "fills" and "hugs" by the layout's
 * own axis, not by width and height, so a row made a column would have what filled its width fill
 * its height, and squeeze it.
 */
function turn(frame: FrameNode, mode: 'HORIZONTAL' | 'VERTICAL' | 'NONE'): void {
  if (frame.layoutMode === mode) return
  const sized = isAuto(frame) ? [frame, ...frame.children] : []
  const held = sized.flatMap((node) =>
    'layoutSizingHorizontal' in node
      ? [{ node, width: node.layoutSizingHorizontal, height: node.layoutSizingVertical }]
      : [],
  )
  frame.layoutMode = mode
  if (mode === 'NONE') return
  for (const { node, width, height } of held) {
    node.layoutSizingHorizontal = width
    node.layoutSizingVertical = height
  }
}

function setLayout(node: SceneNode, look: Look): void {
  const { layout, gap, padding, justify, align } = look
  if ([layout, gap, padding, justify, align].every((one) => one === undefined)) return
  const frame = having(node, 'layoutMode', 'layout') as FrameNode
  if (layout !== undefined) turn(frame, LAYOUTS[layout])
  if (gap !== undefined) frame.itemSpacing = gap
  if (padding !== undefined)
    [frame.paddingTop, frame.paddingRight, frame.paddingBottom, frame.paddingLeft] = padding
  if (justify !== undefined) frame.primaryAxisAlignItems = MAIN[justify]
  if (align !== undefined) frame.counterAxisAlignItems = CROSS[align]
}

function setPaint(node: SceneNode, look: Look): void {
  const { fill, stroke, strokeWidth, radius, opacity, shadow } = look
  if (fill !== undefined) (having(node, 'fills', 'fill') as FrameNode).fills = paints(fill)
  if (stroke !== undefined) {
    const lined = having(node, 'strokes', 'stroke') as FrameNode
    lined.strokes = paints(stroke)
    lined.strokeAlign = 'INSIDE'
  }
  if (strokeWidth !== undefined)
    (having(node, 'strokeWeight', 'stroke') as FrameNode).strokeWeight = strokeWidth
  if (radius !== undefined) {
    const round = having(node, 'topLeftRadius', 'radius') as FrameNode
    ;[round.topLeftRadius, round.topRightRadius, round.bottomRightRadius, round.bottomLeftRadius] =
      radius
  }
  if (opacity !== undefined) (having(node, 'opacity', 'opacity') as FrameNode).opacity = opacity
  if (shadow !== undefined)
    (having(node, 'effects', 'shadow') as FrameNode).effects =
      shadow === null ? [] : [dropShadow(shadow)]
}

/** One axis as the layout has it, or fixed; a size that needs a layout there is none of is said. */
function setSizing(node: LayoutMixin & SceneNode, axis: 'width' | 'height', size: Size): void {
  const how = typeof size === 'number' ? 'FIXED' : SIZINGS[size]
  const inside = isAuto(node.parent)
  if (size === 'fill' && !inside)
    throw new Error(`${called(node)} cannot fill: what it is in has no row or column layout`)
  if (size === 'hug' && !isAuto(node) && !isText(node))
    throw new Error(
      `${called(node)} cannot hug: only text and a frame with a row or column layout do`,
    )
  if (!inside && !isAuto(node)) return
  if (axis === 'width') node.layoutSizingHorizontal = how
  else node.layoutSizingVertical = how
}

/** The size, once the layer stands where it will: what fills is known only there. */
function setSize(node: SceneNode, { width, height }: Look): void {
  if (width === undefined && height === undefined) return
  const layer = having(node, 'resize', 'size of its own')
  if (isText(layer))
    // Text with a width wraps in it and is as tall as its lines; with none it is as wide as they are.
    layer.textAutoResize =
      typeof height === 'number'
        ? 'NONE'
        : width === undefined || width === 'hug'
          ? 'WIDTH_AND_HEIGHT'
          : 'HEIGHT'
  if (typeof width === 'number' || typeof height === 'number')
    layer.resize(
      Math.max(LEAST, typeof width === 'number' ? width : layer.width),
      Math.max(LEAST, typeof height === 'number' ? height : layer.height),
    )
  if (width !== undefined) setSizing(layer as LayoutMixin & SceneNode, 'width', width)
  if (height !== undefined) setSizing(layer as LayoutMixin & SceneNode, 'height', height)
}

/** Where it stands: in a row or a column a place of its own takes it out of the flow. */
function setPlace(node: SceneNode, { x, y }: Look): void {
  if (x === undefined && y === undefined) return
  const layer = having(node, 'x', 'place of its own') as FrameNode
  if (isAuto(node.parent)) layer.layoutPositioning = 'ABSOLUTE'
  if (x !== undefined) layer.x = x
  if (y !== undefined) layer.y = y
}

/** What a layer is, before anything is put in it. */
export async function setLook(node: SceneNode, look: Look, fonts: Fonts): Promise<string | null> {
  if (look.name !== undefined) node.name = look.name
  const instead = await setText(node, look, fonts)
  setLayout(node, look)
  setPaint(node, look)
  return instead
}

/** Its size and place, once it stands in its parent with all it holds. */
export function setStand(node: SceneNode, look: Look): void {
  setSize(node, look)
  setPlace(node, look)
}
