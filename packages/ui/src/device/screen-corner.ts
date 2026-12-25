/**
 * How round a device's own screen is (TERM-183). An Android phone says it with its shape. An iPhone
 * sends its whole picture, square, and draws nothing of worth under the corners of its glass: cut
 * to them, it looks as the phone does. Its screen says its pixels and not its model, and those tell
 * the glass: the sizes with corners, and the corner as Apple's own simulator cuts it, in points. One
 * with a Home button has none, nor has a computer.
 */
import type { ScreenShape } from '@localix-code/contracts'

/** The short and the long side in pixels: how wide it is in points, and its corner. */
const IPHONES: Readonly<Record<string, readonly [width: number, corner: number]>> = {
  '1320x2868': [440, 62],
  '1206x2622': [402, 62],
  '1260x2736': [420, 62],
  '1290x2796': [430, 55],
  '1179x2556': [393, 55],
  '1284x2778': [428, 53.33],
  '1170x2532': [390, 47.33],
  '1080x2340': [375, 44],
  '828x1792': [414, 41.5],
  '1242x2688': [414, 39],
  '1125x2436': [375, 39],
}

/** The corner of `shape` in points of a picture `width` by `height`; null where it is not known. */
export function cornerOf(
  shape: ScreenShape | null,
  { width, height }: { readonly width: number; readonly height: number },
): number | null {
  if (shape === null) return null
  const said = shape.corner ?? 0
  if (said > 0) return (Math.min(width, height) * said) / Math.min(shape.width, shape.height)
  if (shape.os !== 'ios') return null
  const [short, long] = [shape.width, shape.height].toSorted((one, two) => one - two)
  const known = IPHONES[`${String(short)}x${String(long)}`]
  return known === undefined ? null : (Math.min(width, height) * known[1]) / known[0]
}
