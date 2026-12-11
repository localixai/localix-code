//! The Git view's changes as one tree with one Tab stop: groups, folders and files, keys and row actions.
import React, { useEffect } from 'react'
import { Glyph, type GlyphName } from './git-glyphs'
import { LETTERS, basename, spoken, type Row } from '@localix-code/view/git'

// What a row asks of the view: its diff, its file opened, or an operation on what it stands for.
export type Ask = 'diff' | 'open' | 'stage' | 'unstage' | 'discard' | 'toggle'

type Action = { ask: Ask; name: string; glyph: GlyphName }
const OPEN: Action = { ask: 'open', name: 'Open File', glyph: 'open' }
const STAGE: Action = { ask: 'stage', name: 'Stage Changes', glyph: 'plus' }
const UNSTAGE: Action = { ask: 'unstage', name: 'Unstage Changes', glyph: 'minus' }
const DISCARD: Action = { ask: 'discard', name: 'Discard Changes', glyph: 'discard' }

// The icon buttons a row offers when pointed at or picked, in their order at the trailing edge.
function actions(row: Row): Action[] {
  if (row.kind === 'group') {
    if (row.group === 'staged') return [{ ...UNSTAGE, name: 'Unstage All' }]
    if (row.group === 'changes')
      return [
        { ...DISCARD, name: 'Discard All' },
        { ...STAGE, name: 'Stage All' },
      ]
    return []
  }
  const own =
    row.group === 'staged' ? [UNSTAGE] : row.group === 'changes' ? [DISCARD, STAGE] : [STAGE]
  return row.kind === 'file' ? [OPEN, ...own] : own
}

// What Space does on a row (stage or unstage), and what ⌫ does (discard, in Changes alone).
const spaced = (row: Row): Ask | null =>
  actions(row).find((one) => one.ask === 'stage' || one.ask === 'unstage')?.ask ?? null
const erased = (row: Row): Ask | null =>
  actions(row).some((one) => one.ask === 'discard') ? 'discard' : null

const rowId = (at: number) => `git-row-${at}`

const Counts = ({ added, removed }: { added: number | null; removed: number | null }) =>
  added === null && removed === null ? null : (
    <span className="gr-count" aria-hidden="true">{`+${added ?? 0} −${removed ?? 0}`}</span>
  )

function TreeRow({
  row,
  at,
  picked,
  list,
  busy,
  picture,
}: {
  row: Row
  at: number
  picked: boolean
  list: boolean
  busy: boolean
  picture: (name: string) => string | null
}) {
  const folded = row.kind !== 'file'
  const icon =
    row.kind === 'folder'
      ? picture(row.open ? 'folder-open' : 'folder')
      : row.kind === 'file' && row.entry.picture
        ? picture(row.entry.picture)
        : null
  const own = actions(row)
  return (
    <div
      id={rowId(at)}
      className={`gr gr-${row.kind}`}
      role="treeitem"
      aria-level={row.depth}
      aria-expanded={folded ? row.open : undefined}
      aria-selected={picked}
      aria-label={spoken(row)}
      data-key={row.key}
      data-pick={picked ? '' : undefined}
      style={{ paddingLeft: 4 + (row.depth - 1) * 12 }}
    >
      <span className="ch">{folded && <Glyph name="down" />}</span>
      {row.kind !== 'group' && (
        <span className="fi">
          {icon ? (
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <use href={icon} />
            </svg>
          ) : (
            <Glyph name="open" className="glyph" />
          )}
        </span>
      )}
      {row.kind === 'group' ? (
        <span className="gr-name gr-title">{row.title}</span>
      ) : row.kind === 'folder' ? (
        <span className="gr-name">{row.label}</span>
      ) : (
        <span className="gr-name" data-gone={row.entry.status === 'D' ? '' : undefined}>
          {basename(row.entry.path)}
        </span>
      )}
      {row.kind === 'file' && list && row.folder && (
        <span className="gr-dir">
          <span dir="ltr">{row.folder}</span>
        </span>
      )}
      <span className="gr-end">
        {row.kind === 'group' ? (
          <span className="gr-count" aria-hidden="true">
            {row.count}
          </span>
        ) : row.kind === 'file' ? (
          <Counts added={row.entry.added} removed={row.entry.removed} />
        ) : null}
      </span>
      {!!own.length && (
        <span className="gr-acts">
          {own.map(({ ask, name, glyph }) => (
            <button
              key={ask}
              type="button"
              className="btn plain ico"
              tabIndex={-1}
              data-ask={ask}
              disabled={busy && ask !== 'open'}
              aria-label={name}
              title={name}
            >
              <Glyph name={glyph} />
            </button>
          ))}
        </span>
      )}
      {row.kind === 'file' && (
        <span
          className="gr-letter"
          aria-hidden="true"
          style={{ color: `var(--${LETTERS[row.entry.status]?.colour ?? 'ink-2'})` }}
        >
          {row.entry.status}
        </span>
      )}
    </div>
  )
}

// One tree: the rows, the pick (the keyboard's place), and what the person asks of a row.
export function ChangeTree({
  rows,
  pick,
  setPick,
  ask,
  list,
  busy,
  more,
  picture,
}: {
  rows: Row[]
  pick: string | null
  setPick: (key: string | null) => void
  ask: (what: Ask, row: Row) => void
  list: boolean
  busy: boolean
  more: number
  picture: (name: string) => string | null
}) {
  const at = pick === null ? -1 : rows.findIndex((row) => row.key === pick)
  useEffect(() => {
    if (at >= 0) document.getElementById(rowId(at))?.scrollIntoView?.({ block: 'nearest' })
  }, [at])
  function clicked(event: React.MouseEvent) {
    const target = event.target as Element
    const key = target.closest<HTMLElement>('.gr')?.dataset.key
    const row = rows.find((one) => one.key === key)
    if (!row) return
    setPick(row.key)
    const button = target.closest<HTMLButtonElement>('button[data-ask]')
    if (button) return void (button.disabled || ask(button.dataset.ask as Ask, row))
    ask(row.kind === 'file' ? 'diff' : 'toggle', row)
  }
  function keyed(event: React.KeyboardEvent) {
    if (event.ctrlKey || event.altKey || (event.metaKey && event.key !== 'Backspace')) return
    const row = rows[at]
    let to = -2
    if (event.key === 'ArrowDown') to = Math.min(rows.length - 1, at + 1)
    else if (event.key === 'ArrowUp') to = at < 0 ? 0 : Math.max(0, at - 1)
    else if (event.key === 'Home') to = 0
    else if (event.key === 'End') to = rows.length - 1
    else if (!row) return
    else if (event.key === 'ArrowRight') {
      if (row.kind === 'file') return
      if (row.open) to = (rows[at + 1]?.depth ?? -1) > row.depth ? at + 1 : at
      else (ask('toggle', row), (to = at))
    } else if (event.key === 'ArrowLeft') {
      if (row.kind !== 'file' && row.open) (ask('toggle', row), (to = at))
      else to = rows.findLastIndex((one, place) => place < at && one.depth < row.depth)
    } else if (event.key === 'Enter') (ask(row.kind === 'file' ? 'diff' : 'toggle', row), (to = at))
    else if (event.key === ' ') {
      const what = spaced(row)
      if (what && !busy) ask(what, row)
      to = at
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      if (erased(row) && !busy) ask('discard', row)
      to = at
    } else return
    event.preventDefault()
    const next = to >= 0 ? rows[to] : undefined
    if (next) setPick(next.key)
  }
  return (
    <div
      className="git-tree"
      role="tree"
      aria-label="Changes"
      aria-multiselectable={false}
      tabIndex={0}
      aria-activedescendant={at >= 0 ? rowId(at) : undefined}
      onClick={clicked}
      onKeyDown={keyed}
      onFocus={() => {
        const first = rows[0]
        if (at < 0 && first) setPick(first.key)
      }}
    >
      {rows.map((row, place) => (
        <TreeRow
          key={row.key}
          row={row}
          at={place}
          picked={place === at}
          list={list}
          busy={busy}
          picture={picture}
        />
      ))}
      {more > 0 && (
        <div className="gr gr-more" role="none">{`${more.toLocaleString('en-US')} more`}</div>
      )}
    </div>
  )
}
