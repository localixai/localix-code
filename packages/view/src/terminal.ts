/**
 * A terminal's screen after one of the daemon's frames: a full frame is every row; another
 * draws the rows it names over the screen kept. A frame of another size starts from a blank
 * screen of its size, since rows of the old width mean nothing at the new one. Pure: the core
 * and every page fold the same frames by it.
 */
import type { TerminalFrame, TerminalRow, TerminalScreen } from '@localix-code/contracts'

/** The screen after `frame`. */
export function applyFrame(screen: TerminalScreen, frame: TerminalFrame): TerminalScreen {
  const resized = screen.cols !== frame.cols || screen.rows !== frame.rows
  const base: readonly TerminalRow[] =
    frame.full || resized ? Array.from({ length: frame.rows }, () => []) : screen.lines
  const lines = [...base]
  for (const line of frame.lines) {
    if (line.y >= 0 && line.y < frame.rows) lines[line.y] = line.spans
  }
  return {
    cols: frame.cols,
    rows: frame.rows,
    lines,
    cursor: frame.cursor,
    colors: frame.colors ?? screen.colors,
    alternate: frame.alternate,
    found: frame.found,
  }
}
