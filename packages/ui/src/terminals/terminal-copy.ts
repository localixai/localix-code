/**
 * Reading and copying selected text from a drawn terminal screen (`TerminalScreen`).
 * A wrapped row (`screen.wrapped[y]`) continues onto the next row with no line break between them;
 * non-wrapped rows end with a newline and drop trailing padding spaces. Reading from the screen's
 * `.lx-signin-row[data-row]` nodes lets native browser selection (0 ms latency locally and over
 * remote relay, with native iOS/Android selection handles) copy long URLs and commands cleanly.
 */
import type { TerminalScreen } from '@localix-code/contracts'

/** Whether `selection` has a non-empty range inside `container`. */
export function hasSelectionIn(
  container: HTMLElement | null,
  selection: Selection | null = typeof window === 'undefined' ? null : window.getSelection(),
): boolean {
  if (
    container === null ||
    selection === null ||
    selection.isCollapsed ||
    selection.rangeCount === 0
  )
    return false
  const range = selection.getRangeAt(0)
  return container.contains(range.commonAncestorContainer) || range.intersectsNode(container)
}

/** The text of `rowEl` that lies within `range`, clamped to `rowEl`'s bounds. */
function sliceRow(rowEl: Element, range: Range): string {
  const part = document.createRange()
  part.selectNodeContents(rowEl)
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) {
    part.setStart(range.startContainer, range.startOffset)
  }
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) {
    part.setEnd(range.endContainer, range.endOffset)
  }
  return part.toString()
}

/**
 * Joins selected terminal rows into plain text: rows marked wrapped in `wrapped` concatenate
 * directly without an artificial newline; non-wrapped rows trim trailing padding spaces and
 * separate with `\n`.
 */
export function joinSelectedRows(
  rows: readonly { readonly y: number; readonly text: string }[],
  wrapped: readonly boolean[],
): string {
  if (rows.length === 0) return ''
  let out = ''
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (row === undefined) continue
    const last = i === rows.length - 1
    const goesOn = wrapped[row.y] === true
    if (goesOn) {
      out += row.text
    } else {
      out += last ? row.text.trimEnd() : `${row.text.trimEnd()}\n`
    }
  }
  return out
}

/**
 * The text selected inside `container` (the screen's `<pre>`), with wrapped lines joined cleanly.
 * Returns null when the selection is collapsed or lies outside `container`.
 */
export function selectedTerminalText(
  screen: Pick<TerminalScreen, 'wrapped'>,
  container: HTMLElement | null,
  selection: Selection | null = typeof window === 'undefined' ? null : window.getSelection(),
): string | null {
  if (!hasSelectionIn(container, selection) || container === null || selection === null) return null
  const range = selection.getRangeAt(0)
  const nodes = container.querySelectorAll<HTMLElement>('.lx-signin-row[data-row]')
  if (nodes.length === 0) {
    const plain = selection.toString()
    return plain === '' ? null : plain
  }
  const picked: { readonly y: number; readonly text: string }[] = []
  for (const node of nodes) {
    if (!range.intersectsNode(node)) continue
    const y = Number(node.dataset['row'])
    if (!Number.isInteger(y)) continue
    picked.push({ y, text: sliceRow(node, range) })
  }
  if (picked.length === 0) {
    const plain = selection.toString()
    return plain === '' ? null : plain
  }
  const joined = joinSelectedRows(picked, screen.wrapped)
  return joined === '' ? null : joined
}

/** Selects all visible text rows inside `container` (for ⌘A in a terminal). */
export function selectAllIn(
  container: HTMLElement | null,
  selection: Selection | null = typeof window === 'undefined' ? null : window.getSelection(),
): boolean {
  if (container === null || selection === null) return false
  const range = document.createRange()
  range.selectNodeContents(container)
  selection.removeAllRanges()
  selection.addRange(range)
  return true
}

/** Writes the currently selected terminal text to the system clipboard, returning it if copied. */
export function copyTerminalSelection(
  screen: Pick<TerminalScreen, 'wrapped'>,
  container: HTMLElement | null,
): string | null {
  const text = selectedTerminalText(screen, container)
  if (text === null) return null
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => undefined)
  }
  return text
}
