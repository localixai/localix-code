/**
 * The face for a family, a weight and a slant. Figma knows a font by its style's name, and families
 * name the same weight in their own ways ("Semi Bold", "SemiBold"), so the style is found among
 * those the person has; a family they have not got is drawn in Inter, which Figma always has, and
 * said so.
 */
import type { Look } from '../design/spec.ts'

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

const SLANT = /italic|oblique/

const isSlanted = ({ style }: FontName): boolean => SLANT.test(plain(style))

/** The weight a style's name says, slanted or not: "Italic" alone is the regular one. */
const weightOf = (style: string): number | null => {
  const upright = plain(style).replace(SLANT, '') || 'regular'
  return WEIGHTS.find(([, names]) => names.includes(upright))?.[0] ?? null
}

export interface Face {
  readonly name: FontName
  /** The family asked for is not there: which was drawn in its place. */
  readonly instead: string | null
}

export class Fonts {
  private all: Promise<readonly Font[]> | null = null

  /** The face nearest to `from` with the family or the weight asked for, loaded, so text may be set
   *  in it. */
  async face(from: FontName, asked: Pick<Look, 'font' | 'weight'>): Promise<Face> {
    const family = asked.font ?? from.family
    const weight = asked.weight ?? weightOf(from.style) ?? 400
    this.all ??= figma.listAvailableFontsAsync()
    const fonts = (await this.all).map(({ fontName }) => fontName)
    const own = fonts.filter((font) => plain(font.family) === plain(family))
    const faces = own.length > 0 ? own : fonts.filter((font) => font.family === ALWAYS)
    const slanted = faces.filter((face) => isSlanted(face) === isSlanted(from))
    const name = nearest(slanted.length > 0 ? slanted : faces, weight) ?? {
      family: ALWAYS,
      style: 'Regular',
    }
    await figma.loadFontAsync(name)
    return { name, instead: own.length > 0 ? null : `${family} is not here, ${ALWAYS} was used` }
  }
}

/** The style whose weight is the nearest; a family's first where none is known by name. */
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
