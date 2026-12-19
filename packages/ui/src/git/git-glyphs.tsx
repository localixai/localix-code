/** The line glyphs of the Git view and the diff tab: 16 pt grid, one path each, drawn by the sheet. */

// Each a single path, so crossing lines never paint twice (docs/ui.md, Glyphs).
const PATHS = {
  down: 'm4.5 6.5 3.5 3.5 3.5-3.5',
  branch: 'M5 3v10M5 10.5c0-2.5 6-1.5 6-4M11 3.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3z',
  pull: 'M8 3v9M4.5 8.5 8 12l3.5-3.5',
  push: 'M8 13V4M4.5 7.5 8 4l3.5 3.5',
  sync: 'M12.6 8.2a4.6 4.6 0 1 1-1.4-3.5M12.6 3.2v2.6H10',
  publish:
    'M5 11.5H4.3a2.8 2.8 0 0 1-.3-5.6a4 4 0 0 1 7.8-.4a2.6 2.6 0 0 1 .2 6H11M8 13.5V8M6 10l2-2 2 2',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  folder:
    'M2.5 4.6c0-.6.5-1.1 1.1-1.1h2.8l1.5 1.5h4.5c.6 0 1.1.5 1.1 1.1v5.8c0 .6-.5 1.1-1.1 1.1H3.6c-.6 0-1.1-.5-1.1-1.1z',
  plus: 'M8 3.5v9M3.5 8h9',
  minus: 'M3.5 8h9',
  discard: 'M5.5 4 3 6.5 5.5 9M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7',
  open: 'M4.5 2.5h4.6l2.9 2.9v7c0 .6-.5 1.1-1.1 1.1H4.5c-.6 0-1-.5-1-1.1V3.6c0-.6.4-1.1 1-1.1zM9 2.6v2.9h2.9',
  close: 'm4.5 4.5 7 7M11.5 4.5l-7 7',
  error: 'M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM8 5v3.5M8 10.9v.01',
  up: 'M4.5 9.5 8 6l3.5 3.5',
  split:
    'M3.9 3h8.2a1.4 1.4 0 0 1 1.4 1.4v7.2a1.4 1.4 0 0 1-1.4 1.4H3.9a1.4 1.4 0 0 1-1.4-1.4V4.4A1.4 1.4 0 0 1 3.9 3zM8 3v10',
  inline:
    'M3.9 3h8.2a1.4 1.4 0 0 1 1.4 1.4v7.2a1.4 1.4 0 0 1-1.4 1.4H3.9a1.4 1.4 0 0 1-1.4-1.4V4.4A1.4 1.4 0 0 1 3.9 3zM5 6.5h6M5 9.5h6',
  list: 'M3 4.5h.01M6.2 4.5h6.8M3 8h.01M6.2 8h6.8M3 11.5h.01M6.2 11.5h6.8',
  tree: 'M3.5 3.5v8.5h3M3.5 7.5h3M8.5 3.5h4.5M9 7.5h4M9 11.5h4',
} as const

export type GlyphName = keyof typeof PATHS

export const Glyph = ({ name, className = 'glyph' }: { name: GlyphName; className?: string }) => (
  <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)
