/**
 * The face for a family and a weight. Figma knows a font by its style's name, and families name the
 * same weight in their own ways ("Semi Bold", "SemiBold"), so the style is found among those the
 * person has; a family they have not got is drawn in Inter, which Figma always has, and said so.
 */
const WEIGHTS: readonly (readonly [number, readonly string[]])[] = [
  [100, ['thin', 'hairline']],
  [200, ['extralight', 'ultralight']],
  [300, ['light']],
  [400, ['regular', 'normal', 'book', 'roman']],
  [500, ['medium']],
  [600, ['semibold', 'demibold']],
  [700, ['bold']],
  [800, ['extrabold', 'ultrabold']],
  [900, ['black', 'heavy']],
]

const ALWAYS = 'Inter'

const plain = (name: string): string => name.toLowerCase().replaceAll(/[\s_-]/g, '')

const weightOf = (style: string): number | null =>
  WEIGHTS.find(([, names]) => names.includes(plain(style)))?.[0] ?? null

export interface Face {
  readonly name: FontName
  /** The family asked for is not there: which was drawn in its place. */
  readonly instead: string | null
}

export class Fonts {
  private all: Promise<readonly Font[]> | null = null

  /** The face nearest to `weight` in `family`, loaded, so text may be set in it. */
  async face(family: string, weight: number): Promise<Face> {
    this.all ??= figma.listAvailableFontsAsync()
    const fonts = (await this.all).map(({ fontName }) => fontName)
    const own = fonts.filter((font) => plain(font.family) === plain(family))
    const from = own.length > 0 ? own : fonts.filter((font) => font.family === ALWAYS)
    const name = nearest(from, weight) ?? { family: ALWAYS, style: 'Regular' }
    await figma.loadFontAsync(name)
    return { name, instead: own.length > 0 ? null : `${family} is not here, ${ALWAYS} was used` }
  }
}

/** The upright style whose weight is the nearest; a family's first where none is known by name. */
function nearest(faces: readonly FontName[], weight: number): FontName | null {
  let found: { readonly face: FontName; readonly off: number } | null = null
  for (const face of faces) {
    const own = weightOf(face.style)
    if (own === null) continue
    const off = Math.abs(own - weight)
    if (found === null || off < found.off) found = { face, off }
  }
  return found?.face ?? faces[0] ?? null
}
