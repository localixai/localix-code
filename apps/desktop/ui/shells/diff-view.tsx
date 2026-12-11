//! One section of the diff tab drawn: unchanged runs (folded where long), change blocks and their actions.
import React, { memo } from 'react'
import { fold, type Block, type Line, type Parsed } from './diff-lines'
import { words, type Mark } from './diff-words'
import { Glyph, type GlyphName } from './git-glyphs'
import { nth } from '../shared/nth'

// A section's id: Git's (staged, changes, untracked), or one of a turn's files, which is titled
// by its path and offers no action.
export type SectionId = string
const TITLES: Readonly<Record<string, string>> = {
  staged: 'Staged',
  changes: 'Changes',
  untracked: 'Untracked',
}
// The icon buttons a block offers in its section: the action each posts, its name and glyph.
const ACTS: Readonly<Record<string, [string, string, GlyphName][]>> = {
  changes: [
    ['stage', 'Stage Change', 'plus'],
    ['revert', 'Revert Change', 'discard'],
  ],
  staged: [['unstage', 'Unstage Change', 'minus']],
  untracked: [],
}
const actsOf = (section: SectionId) => ACTS[section] ?? []

// A section read once: its lines and blocks, each line's partner across a block (the removed
// line and the added line drawn beside it), and the words that differ between partners.
export type Read = Parsed & { partner: Int32Array; marks: (Mark[] | null)[]; blockAt: Int32Array }

export function read(parsed: Parsed): Read {
  const { lines, blocks } = parsed
  const partner = new Int32Array(lines.length).fill(-1),
    blockAt = new Int32Array(lines.length).fill(-1)
  const marks: (Mark[] | null)[] = new Array(lines.length).fill(null)
  blocks.forEach((block, index) => {
    const removed: number[] = [],
      added: number[] = []
    for (let at = block.from; at < block.to; at++) {
      blockAt[at] = index
      ;(nth(lines, at).kind === '-' ? removed : added).push(at)
    }
    for (let i = 0; i < Math.min(removed.length, added.length); i++) {
      const r = nth(removed, i),
        a = nth(added, i)
      partner[r] = a
      partner[a] = r
      const found = words(nth(lines, r).text, nth(lines, a).text)
      if (found) [marks[r], marks[a]] = found
    }
  })
  return { ...parsed, partner, marks, blockAt }
}

// A line's code, its changed words in marks; an empty line keeps its height.
function code(text: string, marks: Mark[] | null | undefined) {
  if (!marks?.length) return <code>{text || ' '}</code>
  const out: React.ReactNode[] = []
  let at = 0
  marks.forEach(([from, to], index) => {
    if (from > at) out.push(text.slice(at, from))
    out.push(<mark key={index}>{text.slice(from, to)}</mark>)
    at = to
  })
  if (at < text.length) out.push(text.slice(at))
  return <code>{out}</code>
}

const SIGN = { ' ': '', '-': '−', '+': '+' } as const
const KIND = { ' ': 'dl', '-': 'dl dl-del', '+': 'dl dl-add' } as const

// Inline: both numbers, the sign, the code. The chat's Activity draws a call's patch with it too.
const inline = (line: Line, at: number, all: Read) => (
  <div className={KIND[line.kind]} key={at}>
    <span className="dn">{line.old || ''}</span>
    <span className="dn">{line.new || ''}</span>
    <span className="dg" aria-hidden="true">
      {SIGN[line.kind]}
    </span>
    {code(line.text, all.marks[at])}
  </div>
)

// One side of a pair, or the empty place where that side has no line.
const cell = (line: Line | undefined, at: number, all: Read, number: number) =>
  line ? (
    <div className={KIND[line.kind]}>
      <span className="dn">{number}</span>
      <span className="dg" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      {code(line.text, all.marks[at])}
    </div>
  ) : (
    <div className="dl dl-none" aria-hidden="true" />
  )

const Run = memo(function Run({
  from,
  to,
  all,
  wide,
}: {
  from: number
  to: number
  all: Read
  wide: boolean
}) {
  const out: React.ReactNode[] = []
  for (let at = from; at < to; at++) {
    const line = nth(all.lines, at)
    out.push(
      wide ? (
        <div className="dp" key={at}>
          {cell(line, at, all, line.old)}
          {cell(line, at, all, line.new)}
        </div>
      ) : (
        inline(line, at, all)
      ),
    )
  }
  return <>{out}</>
})

const Change = memo(function Change({
  block,
  index,
  all,
  wide,
  picked,
  section,
}: {
  block: Block
  index: number
  all: Read
  wide: boolean
  picked: boolean
  section: SectionId
}) {
  const out: React.ReactNode[] = []
  if (wide) {
    const removed: number[] = [],
      added: number[] = []
    for (let at = block.from; at < block.to; at++)
      (nth(all.lines, at).kind === '-' ? removed : added).push(at)
    // Where one side has run out, its place is empty.
    const side = (at: number | undefined, number: (line: Line) => number) => {
      const line = at === undefined ? undefined : nth(all.lines, at)
      return cell(line, at ?? -1, all, line ? number(line) : 0)
    }
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      out.push(
        <div className="dp" key={i}>
          {side(removed[i], (line) => line.old)}
          {side(added[i], (line) => line.new)}
        </div>,
      )
    }
  } else
    for (let at = block.from; at < block.to; at++) out.push(inline(nth(all.lines, at), at, all))
  return (
    <div
      className="db"
      data-section={section}
      data-block={index}
      data-pick={picked ? '' : undefined}
    >
      {out}
      {!!actsOf(section).length && (
        <div className="db-acts">
          {actsOf(section).map(([action, name, glyph]) => (
            <button
              key={action}
              type="button"
              className="btn plain ico"
              data-hunk={action}
              title={name}
              aria-label={name}
            >
              <Glyph name={glyph} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
})

export const Section = memo(function Section({
  id,
  title,
  all,
  open,
  wide,
  pick,
}: {
  id: SectionId
  title?: string | undefined
  all: Read
  open: ReadonlySet<number>
  wide: boolean
  pick: number
}) {
  const out: React.ReactNode[] = []
  fold(all.lines, all.gaps, open).forEach((part, index) => {
    if (part.type === 'gap')
      return void out.push(<div className="dgap" key={`g${index}`} role="separator" />)
    if (part.type === 'fold') {
      const count = part.to - part.from
      return void out.push(
        <button type="button" className="dfold" key={`f${part.key}`} data-unfold={part.key}>
          {`Show ${count.toLocaleString('en-US')} Unchanged ${count === 1 ? 'Line' : 'Lines'}`}
        </button>,
      )
    }
    let at = part.from
    while (at < part.to) {
      const block = nth(all.blockAt, at)
      if (block >= 0) {
        const one = nth(all.blocks, block)
        out.push(
          <Change
            key={`b${one.from}`}
            block={one}
            index={block}
            all={all}
            wide={wide}
            picked={pick === block}
            section={id}
          />,
        )
        at = one.to
        continue
      }
      let end = at
      while (end < part.to && nth(all.blockAt, end) < 0) end++
      out.push(<Run key={`r${at}`} from={at} to={end} all={all} wide={wide} />)
      at = end
    }
  })
  const heading = title ?? TITLES[id] ?? id
  return (
    <section className="dsec" data-id={id} aria-label={heading}>
      <h2 className="dsec-head">{heading}</h2>
      {all.binary && !all.lines.length ? <p className="diff-empty">Binary file changed.</p> : out}
    </section>
  )
})
