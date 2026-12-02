/**
 * The lines a selection names, pure: 1-based and inclusive, as a file part has them. An empty
 * selection is the cursor's line; a selection that ends at the start of a line leaves that line
 * out, as the person sees it.
 */
export interface Point {
  readonly line: number
  readonly character: number
}

export interface Lines {
  readonly start: number
  readonly end: number
}

export function selectionLines(start: Point, end: Point): Lines {
  const last = end.line > start.line && end.character === 0 ? end.line - 1 : end.line
  return { start: start.line + 1, end: last + 1 }
}
