/**
 * A terminal's screen as the daemon keeps it (`TerminalScreen`): its rows of styled spans, each at
 * its column, and the cursor; fitted to the width it has. The text with no colour of its own takes
 * the page's colours, so the screen sits in the theme as the rest of the ui does; a colour a
 * program chose is drawn as it chose it. Focused, it takes the keyboard and a paste for `type`.
 */
import type {
  TerminalCursor,
  TerminalFound,
  TerminalKey,
  TerminalLook,
  TerminalMark,
  TerminalRow,
  TerminalScreen as Screen,
} from '@localix-code/contracts'
import type { ClipboardEvent, CSSProperties, KeyboardEvent } from 'react'
import { memo, useRef } from 'react'

import {
  copyTerminalSelection,
  hasSelectionIn,
  selectAllIn,
  selectedTerminalText,
} from '../terminals/terminal-copy.ts'
import type { TerminalLinksConfig } from '../terminals/terminal-interact.ts'
import { useScreenLinks } from '../terminals/terminal-interact.ts'
import type { TerminalLink } from '../terminals/terminal-links.ts'
import { linkTitle } from '../terminals/terminal-links.ts'
import { charCount, charsOf, handleClipboardShortcut, keyOf } from './terminal-keys.ts'

const DEFAULT_FG = 'var(--lx-fg)'
const DEFAULT_BG = 'var(--lx-on-ink)'

/** Its colours, swapped when inverse: a side with none of its own takes the page's. */
function colorsOf(look: TerminalLook): CSSProperties {
  const fg = look.inverse ? (look.bg ?? DEFAULT_BG) : look.fg
  const bg = look.inverse ? (look.fg ?? DEFAULT_FG) : look.bg
  return {
    ...(fg === undefined ? {} : { color: fg }),
    ...(bg === undefined ? {} : { background: bg }),
  }
}

/** The lines drawn through, under and over it. */
function linesOf(look: TerminalLook): CSSProperties {
  const drawn = [
    look.underline === undefined ? null : 'underline',
    look.strike ? 'line-through' : null,
    look.overline ? 'overline' : null,
  ].filter((line) => line !== null)
  if (drawn.length === 0) return {}
  const kind = look.underline === 'single' ? undefined : look.underline
  return {
    textDecorationLine: drawn.join(' '),
    ...(kind === undefined
      ? {}
      : { textDecorationStyle: kind as CSSProperties['textDecorationStyle'] }),
    ...(look.underlineColor === undefined ? {} : { textDecorationColor: look.underlineColor }),
  }
}

/** The CSS each flag of a look sets. */
const FLAGS: readonly [keyof TerminalLook, CSSProperties][] = [
  ['bold', { fontWeight: 600 }],
  ['italic', { fontStyle: 'italic' }],
  ['faint', { opacity: 0.6 }],
  ['invisible', { visibility: 'hidden' }],
]

const STYLE_CACHE = new WeakMap<TerminalLook, CSSProperties>()

function styleOf(look: TerminalLook | null): CSSProperties | undefined {
  if (look === null) return undefined
  const cached = STYLE_CACHE.get(look)
  if (cached !== undefined) return cached
  const flags = FLAGS.filter(([flag]) => look[flag] === true).map(([, css]) => css)
  const built = Object.assign({}, colorsOf(look), linesOf(look), ...flags)
  STYLE_CACHE.set(look, built)
  return built
}

/** The cells of a row, one per column, each with its span's look: where the cursor is drawn. */
function cellsOf(row: TerminalRow): { text: string; look: TerminalLook | null }[] {
  const cells: { text: string; look: TerminalLook | null }[] = []
  for (const span of row) {
    while (cells.length < span.x) cells.push({ text: ' ', look: null })
    if (span.wide) {
      cells.push({ text: span.text, look: span.look }, { text: '', look: span.look })
      continue
    }
    for (const char of charsOf(span.text)) cells.push({ text: char, look: span.look })
  }
  return cells
}

/** A row as spans, the cursor's cell its own span; memoized so unchanged rows keep their DOM
 *  nodes untouched during live output and never disrupt an active text selection. */
const ScreenRow = memo(function ScreenRow({
  y,
  row,
  cursor,
}: {
  readonly y: number
  readonly row: TerminalRow
  readonly cursor: number | null
}) {
  if (cursor === null) {
    let col = 0
    return (
      <span className="lx-signin-row" data-row={y}>
        {row.map((span) => {
          const gap = ' '.repeat(Math.max(0, span.x - col))
          col = span.x + (span.wide ? 2 : charCount(span.text))
          return (
            <span key={span.x}>
              {gap}
              <span style={styleOf(span.look)}>{span.text}</span>
            </span>
          )
        })}
      </span>
    )
  }
  const cells = cellsOf(row)
  while (cells.length <= cursor) cells.push({ text: ' ', look: null })
  return (
    <span className="lx-signin-row" data-row={y}>
      {cells.map((cell, at) => (
        // The cells are the row's, in place: a cell's column is what it is.
        // eslint-disable-next-line react/no-array-index-key
        <span key={at} className={at === cursor ? 'lx-signin-cursor' : undefined}>
          <span style={at === cursor ? undefined : styleOf(cell.look)}>{cell.text}</span>
        </span>
      ))}
    </span>
  )
})

const same = (a: TerminalMark, b: TerminalMark | null) =>
  b !== null && a.y === b.y && a.from === b.from && a.to === b.to

/** A find's matches over the rows, each a box at its row and columns; the current one stronger. */
function Marks({ found }: { readonly found: TerminalFound | null }) {
  if (found === null) return null
  return (
    <>
      {found.marks.map((mark) => (
        <span
          key={`${mark.y}:${mark.from}`}
          aria-hidden="true"
          className={
            same(mark, found.current) ? 'lx-term-mark lx-term-mark-current' : 'lx-term-mark'
          }
          style={
            {
              '--lx-mark-y': mark.y,
              '--lx-mark-x': mark.from,
              '--lx-mark-w': mark.to - mark.from + 1,
            } as CSSProperties
          }
        />
      ))}
    </>
  )
}

/** Underlines the currently hovered URL or file path without mutating text DOM nodes. */
function LinkMarks({ link }: { readonly link: TerminalLink | null }) {
  if (link === null) return null
  return (
    <>
      {link.marks.map((mark) => (
        <span
          key={`${mark.y}:${mark.from}`}
          aria-hidden="true"
          className="lx-term-link-hover"
          style={
            {
              '--lx-mark-y': mark.y,
              '--lx-mark-x': mark.from,
              '--lx-mark-w': mark.to - mark.from + 1,
            } as CSSProperties
          }
        />
      ))}
    </>
  )
}

const cursorAt = (cursor: TerminalCursor | null, y: number): number | null =>
  cursor?.y === y ? cursor.x : null

/** Reads clipboard text and sends it as one terminal paste event. */
function pasteFromClipboard(type: (keys: readonly TerminalKey[]) => void): void {
  if (!navigator.clipboard?.readText) return
  void navigator.clipboard
    .readText()
    .then((text) => (text === '' ? undefined : type([{ type: 'paste', text }])))
    .catch(() => undefined)
}

export function TerminalScreen({
  screen,
  label,
  type,
  font,
  fill = false,
  tabMoves = false,
  links,
}: {
  readonly screen: Screen
  readonly label: string
  /** What the person typed; none while the program does not take keys. */
  readonly type: ((keys: readonly TerminalKey[]) => void) | null
  /** The font's size in px, which the screen was sized by; absent, the ui's small text. */
  readonly font?: number | undefined
  /** Drawn edge to edge over the place it fills, with no frame of its own: a terminal shown. */
  readonly fill?: boolean
  /** Tab is the page's here: it moves the focus on, so the keyboard is never held by a screen
   *  that stands among a page's controls; the program's Tab is a key beside it. */
  readonly tabMoves?: boolean
  /** Clickable URL and file-path detection; absent on embedded sign-in terminals. */
  readonly links?: TerminalLinksConfig | undefined
}) {
  const pre = useRef<HTMLPreElement>(null)
  const measure = useRef<HTMLSpanElement>(null)
  const linkUi = useScreenLinks(pre, measure, screen, links)
  const lines = screen.lines.map((row, y) => (
    // The rows are the screen's, in place: a row's index is what it is.
    // eslint-disable-next-line react/no-array-index-key
    <ScreenRow key={y} y={y} row={row} cursor={type ? cursorAt(screen.cursor, y) : null} />
  ))
  const onCopy = (event: ClipboardEvent) => {
    const text = selectedTerminalText(screen, pre.current)
    if (text === null) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const handled = handleClipboardShortcut(event, {
      selected: hasSelectionIn(pre.current),
      copy: () => copyTerminalSelection(screen, pre.current),
      paste: type === null ? null : () => pasteFromClipboard(type),
      selectAll: () => selectAllIn(pre.current),
    })
    if (handled || (tabMoves && event.key === 'Tab')) return
    const key = type ? keyOf(event) : null
    if (key === null || type === null) return
    event.preventDefault()
    type([key])
  }
  const onPaste = (event: ClipboardEvent) => {
    const text = event.clipboardData.getData('text/plain')
    if (type === null || text === '') return
    event.preventDefault()
    type([{ type: 'paste', text }])
  }
  const style = {
    '--lx-term-cols': screen.cols,
    ...(font === undefined ? {} : { '--lx-term-font': `${font}px` }),
  } as CSSProperties
  return (
    <div className={fill ? 'lx-signin-term lx-signin-term-fill' : 'lx-signin-term'} style={style}>
      <span className="lx-term-font-measure" aria-hidden="true" />
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <pre
        ref={pre}
        className="lx-signin-screen"
        role="log"
        aria-live="polite"
        aria-label={label}
        tabIndex={type ? 0 : -1}
        data-link-hover={linkUi.hovered !== null ? '' : undefined}
        title={linkUi.hovered ? linkTitle(linkUi.hovered.target) : undefined}
        onCopy={onCopy}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        onMouseMove={links ? linkUi.onMouseMove : undefined}
        onMouseLeave={links ? linkUi.onMouseLeave : undefined}
        onClick={links ? linkUi.onClick : undefined}
      >
        <span ref={measure} className="lx-term-measure" aria-hidden="true" />
        <Marks found={screen.found} />
        <LinkMarks link={linkUi.hovered} />
        {lines}
      </pre>
    </div>
  )
}
