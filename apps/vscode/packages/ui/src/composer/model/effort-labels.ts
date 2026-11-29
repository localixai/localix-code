/**
 * The effort's segment labels for the width each segment has: the values' own names when every
 * one fits, else the short forms we keep for the words effort levels use (`Medium` → `Med`,
 * `Xhigh` → `XHigh`); a name we have no short form for stays whole. Never cut with an ellipsis.
 * Pure: the width of a name is estimated from its letters at the segment's type size.
 */

const SHORT: Readonly<Record<string, string>> = {
  medium: 'Med',
  minimal: 'Min',
  maximum: 'Max',
  xhigh: 'XHigh',
  'extra high': 'XHigh',
  'x-high': 'XHigh',
  ultra: 'Ultra',
}

/** About how wide a letter is at the segments' 11px type, and the segment's own padding. */
const LETTER = 6.2
const PADDING = 10

const fits = (name: string, width: number): boolean => name.length * LETTER + PADDING <= width

export function effortLabels(names: readonly string[], segment: number): readonly string[] {
  if (names.every((name) => fits(name, segment))) return names
  return names.map((name) => SHORT[name.trim().toLowerCase()] ?? name)
}

/** The room each of `count` equal segments has in a control `width` wide, 2px apart. */
export function segmentWidth(width: number, count: number): number {
  if (count <= 0) return width
  const GAP = 2
  const INSET = 4
  return (width - INSET - GAP * (count - 1)) / count
}
