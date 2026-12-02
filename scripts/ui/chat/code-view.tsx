//! What a call gave back, drawn as the app draws it elsewhere: a patch in the diff tab's lines
//! (`shells/diff-view.tsx`, `src/page/diff-lines.css`: both numbers, the sign, the changed words
//! marked), a file's code in the same line with its one number, coloured by flowdown's
//! highlighter, and what a command printed as a terminal shows it. Each lies flat in its step's
//! Out; a long one shows its first lines and one row for the rest.
import React, { memo, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { highlight } from '@localix-ai/flowdown/highlight'
import { inline, read } from '../shells/diff-view'
import { parse, type Line } from '../shells/diff-lines'
import { nth } from '../shared/nth'
import type { CustomStyle } from '../shared/style'
import { FileLink } from './path-link'
import type { Terminal } from './terminals'
import { languageOf, type Code } from './tool-text'

const shownLines = 200
const escapes = new RegExp(`${String.fromCharCode(27)}(?:\\[[0-?]*[ -/]*[@-~]|\\][^\\u0007]*\\u0007|.)`, 'g')
const entities: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;' }
const escaped = (text: string) => text.replace(/[&<>]/g, (char) => entities[char] ?? char)

/** The first lines of a long list, and one row that shows the rest. */
export function useShown(count: number): [shown: number, more: ReactNode] {
  const [all, showAll] = useState(false)
  const shown = all ? count : Math.min(count, shownLines)
  const more = shown < count ? <button type="button" className="btn plain tool-more" onClick={() => showAll(true)}>
    Show All {count.toLocaleString('en-US')} Lines</button> : null
  return [shown, more]
}

/** The gutter for numbers up to `most`: as many digits, and the diff tab's room around them. */
const gutter = (most: number | undefined, room = 12): CustomStyle => ({ '--num': `calc(${String(Math.max(most || 1, 1)).length}ch + ${room}px)` })

/** A file's code: its numbers, its lines coloured when the language is known. */
export const CodeView = memo(function CodeView({ code, path }: { code: Code; path: string | null }) {
  const html = useMemo(() => {
    const language = code.language || languageOf(path)
    const reader = language ? highlight.lines?.(language) ?? null : null
    let state = reader?.start
    return code.lines.map(({ text }) => {
      if (!reader) return escaped(text)
      const line = reader.line(text, state)
      state = line.end
      return line.html
    })
  }, [code, path])
  const [shown, more] = useShown(code.lines.length)
  return <>
    <div className="code-lines flowdown" role="group" aria-label="Code" style={gutter(code.lines.at(-1)?.n, 20)}>
      {code.lines.slice(0, shown).map((line, at) => <div className="dl dl-code" key={at}>
        <span className="dn">{line.n}</span>
        <code dangerouslySetInnerHTML={{ __html: html[at] || ' ' }} />
      </div>)}
    </div>
    {more}
  </>
})

/** A patch's text read as the diff tab reads it, or the two texts of an ACP diff as one change. */
function readPatch(patch: string | null, before: unknown, after: unknown) {
  if (patch != null) return read(parse(patch))
  const old = String(before ?? '').split('\n')
  const next = String(after ?? '').split('\n')
  let head = 0
  let tail = 0
  while (head < old.length && head < next.length && old[head] === next[head]) head++
  while (tail < old.length - head && tail < next.length - head && old.at(-1 - tail) === next.at(-1 - tail)) tail++
  const lines: Line[] = [
    ...old.slice(head, old.length - tail).map((text, at): Line => ({ kind: '-', old: head + at + 1, new: 0, text })),
    ...next.slice(head, next.length - tail).map((text, at): Line => ({ kind: '+', old: 0, new: head + at + 1, text })),
  ]
  const block = { from: 0, to: lines.length, oldStart: 0, oldLines: 0, newStart: 0, newLines: 0, lines: [] }
  return read({ lines, blocks: lines.length ? [block] : [], gaps: new Set(), binary: false })
}

/** One file's change as the diff tab draws it inline, under its file's link and what it added
 *  and removed when the step names more than one file (`head`). */
interface DiffViewProps {
  readonly path: string | null
  /** The patch's text; none for an ACP diff, given as its two texts. */
  readonly patch?: string | null
  readonly before?: unknown
  readonly after?: unknown
  readonly head?: boolean
}

export const DiffView = memo(function DiffView({ path, patch = null, before, after, head = false }: DiffViewProps) {
  const all = useMemo(() => readPatch(patch, before, after), [patch, before, after])
  const [shown, more] = useShown(all.lines.length)
  const added = all.lines.filter((line) => line.kind === '+').length
  const removed = all.lines.filter((line) => line.kind === '-').length
  const most = all.lines.reduce((top, line) => Math.max(top, line.old, line.new), 1)
  const rows: ReactNode[] = []
  for (let at = 0; at < shown; at++) {
    if (all.gaps.has(at)) rows.push(<div className="dgap" key={`g${at}`} role="separator" />)
    rows.push(inline(nth(all.lines, at), at, all))
  }
  return <>
    {head && path && <div className="code-head"><FileLink path={path} code bare />
      <span className="diff-count"><span className="plus">+{added}</span><span className="minus">−{removed}</span></span>
    </div>}
    <div className="code-lines" role="group" aria-label="Changes" style={gutter(most)}>{rows}</div>
    {more}
  </>
})

/** What a terminal is read from: the chat's terminals, or none to read. */
interface Source {
  readonly subscribe: (listener: () => void) => () => void
  readonly get: (id: string) => Terminal | undefined
}
const quiet: Source = { subscribe: () => () => {}, get: () => undefined }

/** The terminal `id` as localixd tells it (`terminals.ts`): its command, output and exit. */
export function useTerminal(terminals: Source = quiet, id: string | null = null): Terminal | undefined {
  return useSyncExternalStore(terminals.subscribe, () => (id ? terminals.get(id) : undefined))
}

/** How a command ended when it did not end well: its code or its signal, when it was told. */
export function exitWords(exit: Terminal['exit'] | undefined): string | null {
  if (exit?.signal) return `Killed by ${exit.signal}`
  return typeof exit?.code === 'number' && exit.code !== 0 ? `exit ${exit.code}` : null
}

/** Text a call printed or gave back, as a terminal shows it: escapes taken out, a redrawn line
 *  (progress) as it was last drawn, wrapped, its first lines and one row for the rest; while it
 *  runs it follows its end. */
export const Console = memo(function Console({ text, live = false }: { text: string; live?: boolean }) {
  const lines = useMemo(() => text.replace(escapes, '').replace(/\r\n/g, '\n').split('\n')
    .map((line) => line.split('\r').at(-1)).join('\n').replace(/\n+$/, '').split('\n'), [text])
  const [shown, more] = useShown(lines.length)
  const box = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    if (live && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines, live])
  // While it runs, its newest lines are the ones to see.
  const visible = live ? lines.slice(-shownLines) : lines.slice(0, shown)
  return <>
    <pre ref={box} className="io-text" tabIndex={0}>{visible.join('\n')}</pre>
    {!live && more}
  </>
})
