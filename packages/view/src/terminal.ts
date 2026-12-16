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
  const wrapped =
    frame.full || resized ? Array.from({ length: frame.rows }, () => false) : [...screen.wrapped]
  for (const line of frame.lines) {
    if (line.y < 0 || line.y >= frame.rows) continue
    lines[line.y] = line.spans
    wrapped[line.y] = line.wrapped
  }
  return {
    cols: frame.cols,
    rows: frame.rows,
    lines,
    wrapped,
    cursor: frame.cursor,
    colors: frame.colors ?? screen.colors,
    alternate: frame.alternate,
    found: frame.found,
  }
}

/**
 * Each terminal's name as a person reads it, by its id: the program in front of it (`zsh`,
 * `npm`), else `Terminal`; a name two share is told apart by its place among them, the first
 * alone and the next `zsh 2`. A tab, a chip and the reader of a chip's text all take it from
 * here, so the name a chip carries finds the terminal its tab shows.
 */
export function terminalNames(
  entries: readonly { readonly id: string; readonly program: string | null }[],
): ReadonlyMap<string, string> {
  const seen = new Map<string, number>()
  const names = new Map<string, string>()
  for (const entry of entries) {
    const base = entry.program?.split('/').at(-1) || 'Terminal'
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    names.set(entry.id, count === 1 ? base : `${base} ${count}`)
  }
  return names
}
