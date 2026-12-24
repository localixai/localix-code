/**
 * The picture a drag carries under the pointer: a small chip, a file's or folder's line glyph and
 * the first name, "+N" when more go with it. Drawn once at the start (a browser takes the drag's
 * picture then and keeps it), from the tokens, so it follows the theme.
 */

/** The two glyphs, as the strokes of each. */
const FILE = ['M4 1.5h5L12.5 5v9.5h-8.5z', 'M9 1.5V5h3.5']
const FOLDER = ['M1.5 3.5h4.5l1.5 1.5h7v8.5h-13z']
const SVG = 'http://www.w3.org/2000/svg'

function glyphOf(strokes: readonly string[]): SVGElement {
  const glyph = document.createElementNS(SVG, 'svg')
  glyph.setAttribute('viewBox', '0 0 16 16')
  glyph.setAttribute('aria-hidden', 'true')
  for (const stroke of strokes) {
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', stroke)
    glyph.append(path)
  }
  return glyph
}

/** Sets the chip for `names` (the first shown, the rest counted) on a drag starting now. */
export function setDragChip(
  data: Pick<DataTransfer, 'setDragImage'>,
  names: readonly string[],
  folder: boolean,
): void {
  if (typeof document === 'undefined' || names.length === 0) return
  const chip = document.createElement('div')
  chip.className = 'lx-drag-chip'
  chip.append(glyphOf(folder ? FOLDER : FILE))
  const name = document.createElement('span')
  name.textContent = names[0] ?? ''
  chip.append(name)
  if (names.length > 1) {
    const more = document.createElement('span')
    more.className = 'lx-drag-chip-more'
    more.textContent = `+${names.length - 1}`
    chip.append(more)
  }
  document.body.append(chip)
  data.setDragImage(chip, 12, 12)
  // The browser has taken its picture once this task ends; the element is then let go.
  setTimeout(() => chip.remove(), 0)
}
